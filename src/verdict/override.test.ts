import { assert, assertEquals, assertThrows } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { writeBackSignal } from "../writeback/writeback.ts";
import { detectRegression } from "./engine.ts";
import { runIngest } from "../overlay/ingest.ts";
import { createStubAnalyzer } from "../agent/stub-analyzer.ts";
import type { SentryPort } from "../sentry/port.ts";
import type { PostHogPort } from "../posthog/port.ts";
import { enrich, type EnrichmentPorts } from "../enrichment/enrich.ts";
import { saveEnrichment } from "../enrichment/store.ts";
import { listTriageItems } from "../signal/store.ts";
import { VERDICTS } from "./engine.ts";
import { overrideOne, proposeVerdict } from "./service.ts";
import {
  confirmVerdict,
  getVerdict,
  getVerdictHistory,
  overrideVerdict,
} from "./store.ts";

const SIGNAL = "sentry:4509876543";

const mockSentry: SentryPort = {
  getIssue: (sentryIssueId) =>
    Promise.resolve({
      sentryIssueId,
      title: "Boom",
      status: "unresolved",
      category: "error",
      userCount: 99,
      events: 200,
      firstSeen: "2026-06-20T00:00:00.000Z",
      lastSeen: "2026-06-24T00:00:00.000Z",
      culprit: "svc.fn (a.ts)",
    }),
  getResource: () => Promise.resolve({ fingerprint: "fp-1", stacktrace: "Error: Boom" }),
};
const mockPostHog: PostHogPort = { lookupImpact: () => Promise.resolve(undefined) };
const ports: EnrichmentPorts = {
  sentry: mockSentry,
  posthog: mockPostHog,
  analyzer: createStubAnalyzer(),
};

const setup = async () => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  const item = listTriageItems(db).find((i) => i.signalId === SIGNAL)!;
  const summary = await enrich(item, ports);
  saveEnrichment(db, summary);
  return db;
};

const OVERRIDABLE = VERDICTS; // all 6; "duplicate" is not in the taxonomy

Deno.test("override: sets each of the 6 verdicts as proposed with the human rationale", async () => {
  for (const v of OVERRIDABLE) {
    const db = await setup();
    const state = overrideOne(db, SIGNAL, v, "manual override by lead")!;
    assertEquals(state.verdict, v);
    assertEquals(state.status, "proposed");
    assertEquals(state.confirmedAt, null);
    assertEquals(state.rationale, "manual override by lead");
    db.close();
  }
});

Deno.test("override: default rationale when none provided", async () => {
  const db = await setup();
  const state = overrideOne(db, SIGNAL, "wontfix")!;
  assertEquals(state.verdict, "wontfix");
  assert(state.rationale && state.rationale.length > 0);
  db.close();
});

Deno.test("override: previously-confirmed item resets to proposed (re-triage) + appends history", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL); // engine → actionable
  confirmVerdict(db, SIGNAL);
  assertEquals(getVerdict(db, SIGNAL)?.status, "confirmed");

  const overridden = overrideOne(db, SIGNAL, "false-positive", "lead disagrees")!;
  assertEquals(overridden.status, "proposed");
  assertEquals(overridden.verdict, "false-positive");
  assertEquals(overridden.confirmedAt, null);

  const history = getVerdictHistory(db, SIGNAL);
  // proposed (engine) + confirmed (engine) + proposed (override) = 3.
  assertEquals(history.map((h) => h.status), ["proposed", "confirmed", "proposed"]);
  // Prior decision retained.
  const confirmed = history.filter((h) => h.status === "confirmed");
  assertEquals(confirmed.length, 1);
  assertEquals(confirmed[0].verdict, "actionable");
  // Override history row captures the current metrics snapshot.
  const last = history[history.length - 1];
  assertEquals(last.snapshot.events, 200);
  assertEquals(last.snapshot.fingerprint, "fp-1");
  db.close();
});

Deno.test("override: 'duplicate' is rejected", async () => {
  const db = await setup();
  // deno-lint-ignore no-explicit-any
  assertThrows(() => overrideVerdict(db, SIGNAL, "duplicate" as any));
  db.close();
});

Deno.test("override: non-taxonomy verdict is rejected", async () => {
  const db = await setup();
  // deno-lint-ignore no-explicit-any
  assertThrows(() => overrideVerdict(db, SIGNAL, "garbage" as any));
  db.close();
});

Deno.test("override: unknown signal → undefined (no row created)", async () => {
  const db = await setup();
  assertEquals(overrideOne(db, "sentry:nope", "stale"), undefined);
  db.close();
});

Deno.test("override: works pre-enrichment with an empty snapshot", () => {
  const db = openDb(":memory:");
  migrate(db);
  return runIngest(db, createFixtureLinearPort()).then(() => {
    const state = overrideOne(db, SIGNAL, "monitor", "watch it")!;
    assertEquals(state.status, "proposed");
    assertEquals(state.verdict, "monitor");
    const last = getVerdictHistory(db, SIGNAL).at(-1)!;
    assertEquals(last.snapshot.events, null);
    db.close();
  });
});

Deno.test("override→confirm: overridden actionable reuses the single write-back path", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  overrideOne(db, SIGNAL, "actionable", "lead says fix it");
  // Override alone never writes back: still proposed.
  const proposedWrite = (await writeBackSignal(db, port, SIGNAL))!;
  assertEquals(proposedWrite.wrote, false);
  assertEquals(port.comments().length, 0);

  // Confirming the overridden verdict goes through the SAME confirm path.
  confirmVerdict(db, SIGNAL);
  const receipt = (await writeBackSignal(db, port, SIGNAL))!;
  assertEquals(receipt.wrote, true);
  assertEquals(receipt.verdict, "actionable");
  assert(port.comments().length > 0);
  db.close();
});

Deno.test("override→confirm: overridden false-positive does NOT write back + is the S07 baseline", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  overrideOne(db, SIGNAL, "false-positive", "noise");
  confirmVerdict(db, SIGNAL);

  const receipt = (await writeBackSignal(db, port, SIGNAL))!;
  assertEquals(receipt.wrote, false);
  assertEquals(receipt.reason, "not_actionable");
  assertEquals(port.comments().length, 0);

  // S07: the confirmed dispatched override is now a regression baseline. Build a
  // history whose baseline had gone quiet, then recur → detectRegression fires.
  const history = getVerdictHistory(db, SIGNAL);
  const baseline = history.filter((h) => h.status === "confirmed").at(-1)!;
  assertEquals(baseline.verdict, "false-positive");
  // Quiet baseline (lastSeen long before dispatch) + a fresh recurrence.
  const quietHistory = history.map((h) =>
    h.status === "confirmed"
      ? { ...h, at: "2026-06-24T00:00:00.000Z", snapshot: { ...h.snapshot, lastSeen: "2026-05-01T00:00:00.000Z" } }
      : h
  );
  const recurring = { events: 9999, lastSeen: "2026-06-30T00:00:00.000Z", fingerprint: "fp-1" };
  const regression = detectRegression(quietHistory, recurring);
  assertEquals(regression.isRegression, true);
  assertEquals(regression.priorVerdict, "false-positive");
  db.close();
});

// No automated module (pass/enrichment/engine) imports or calls the override.
Deno.test("override: no automated path calls overrideVerdict/overrideOne", async () => {
  const automated = [
    "../pass/orchestrator.ts",
    "../enrichment/service.ts",
    "../enrichment/enrich.ts",
    "./engine.ts",
    "./service.ts", // service must DEFINE overrideOne but never auto-CALL it
  ];
  for (const rel of automated) {
    const url = new URL(rel, import.meta.url);
    const src = await Deno.readTextFile(url);
    // engine/pass/enrichment must not reference the override at all.
    if (rel !== "./service.ts") {
      assert(
        !/override(Verdict|One)/.test(src),
        `${rel} must not reference the manual override`,
      );
    }
  }
  // The Pass orchestrator's deps surface must not wire an override step.
  const orch = await Deno.readTextFile(new URL("../pass/orchestrator.ts", import.meta.url));
  assert(!/override/i.test(orch), "Pass must never override");
});
