import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { createStubAnalyzer } from "../agent/stub-analyzer.ts";
import type { SentryPort } from "../sentry/port.ts";
import type { PostHogPort } from "../posthog/port.ts";
import { enrich, type EnrichmentPorts } from "../enrichment/enrich.ts";
import { saveEnrichment } from "../enrichment/store.ts";
import { listTriageItems } from "../signal/store.ts";
import { proposeVerdict } from "./service.ts";
import { confirmVerdict, getVerdict, getVerdictHistory } from "./store.ts";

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

Deno.test("persistence: proposing records a proposed verdict with no confirmedAt", async () => {
  const db = await setup();
  const state = proposeVerdict(db, SIGNAL)!;
  assertEquals(state.status, "proposed");
  assertEquals(state.verdict, "actionable");
  assertEquals(state.confirmedAt, null);
  assert(state.proposedAt.length > 0);
  db.close();
});

Deno.test("persistence: confirming flips proposed → confirmed and records confirmedAt", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  const confirmed = confirmVerdict(db, SIGNAL)!;
  assertEquals(confirmed.status, "confirmed");
  assert(confirmed.confirmedAt && confirmed.confirmedAt.length > 0);
  db.close();
});

Deno.test("persistence: proposing does NOT confirm — confirm is the only status flip", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  // Re-propose repeatedly: status stays 'proposed', never auto-confirms.
  proposeVerdict(db, SIGNAL);
  proposeVerdict(db, SIGNAL);
  assertEquals(getVerdict(db, SIGNAL)?.status, "proposed");
  db.close();
});

Deno.test("persistence: confirming twice does not double-confirm", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  const first = confirmVerdict(db, SIGNAL)!;
  const second = confirmVerdict(db, SIGNAL)!;
  assertEquals(first.confirmedAt, second.confirmedAt);
  const confirmEntries = getVerdictHistory(db, SIGNAL).filter((h) => h.status === "confirmed");
  assertEquals(confirmEntries.length, 1);
  db.close();
});

Deno.test("persistence: re-proposing after confirm resets to proposed and clears confirmedAt", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);
  const reproposed = proposeVerdict(db, SIGNAL)!;
  assertEquals(reproposed.status, "proposed");
  assertEquals(reproposed.confirmedAt, null);
  db.close();
});

Deno.test("history: every transition is appended for S07 regression to read", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);
  const history = getVerdictHistory(db, SIGNAL);
  assertEquals(history.map((h) => h.status), ["proposed", "confirmed"]);
  assertEquals(history.every((h) => h.verdict === "actionable"), true);
  db.close();
});

Deno.test("history: each row keeps dispatch-time metric snapshot + rationale, in order", async () => {
  const db = await setup();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);
  const history = getVerdictHistory(db, SIGNAL);

  // Baseline captured from enrichment (mock Sentry: events 200, fp-1).
  for (const h of history) {
    assertEquals(h.snapshot.events, 200);
    assertEquals(h.snapshot.lastSeen, "2026-06-24T00:00:00.000Z");
    assertEquals(h.snapshot.fingerprint, "fp-1");
    assert(h.rationale && h.rationale.length > 0);
  }
  // Confirm carries the same baseline as the proposal it approves.
  assertEquals(history[0].snapshot, history[1].snapshot);
  // Ordered ascending by time.
  assert(history[0].at <= history[1].at);
  db.close();
});

Deno.test("propose: no enrichment → not proposable (undefined)", async () => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  assertEquals(proposeVerdict(db, SIGNAL), undefined);
  db.close();
});
