import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort, type FixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { createStubAnalyzer } from "../agent/stub-analyzer.ts";
import type { SentryPort } from "../sentry/port.ts";
import type { PostHogPort } from "../posthog/port.ts";
import { enrich, type EnrichmentPorts } from "../enrichment/enrich.ts";
import { saveEnrichment } from "../enrichment/store.ts";
import { listTriageItems } from "../signal/store.ts";
import { proposeVerdict } from "../verdict/service.ts";
import { confirmVerdict, recordProposed } from "../verdict/store.ts";
import { propose, snapshotOf } from "../verdict/engine.ts";
import { setOwner } from "../owner/store.ts";
import { ACTIONABLE_STATUS, writeBackSignal } from "./writeback.ts";

const SIGNAL = "sentry:4509876543"; // lin_001 + lin_002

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

Deno.test("write-back: confirmed actionable posts comment + sets status for EVERY issue", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);

  const receipt = (await writeBackSignal(db, port, SIGNAL))!;

  assertEquals(receipt.wrote, true);
  assertEquals(receipt.verdict, "actionable");
  assertEquals(receipt.issues.length, 2);
  assertEquals(port.comments().length, 2);
  assertEquals(port.statuses().length, 2);
  assertEquals(port.comments().map((c) => c.issueId).sort(), ["lin_001", "lin_002"]);
  assert(port.statuses().every((s) => s.status === ACTIONABLE_STATUS));
  // The comment carries the enrichment summary (root cause + Sentry metrics).
  assert(port.comments().every((c) => c.body.includes("Sentry")));
  assert(port.comments().every((c) => c.body.includes("Users affected: 99")));
  db.close();
});

Deno.test("write-back: does NOT fire for a proposed (unconfirmed) verdict", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  proposeVerdict(db, SIGNAL);

  const receipt = (await writeBackSignal(db, port, SIGNAL))!;

  assertEquals(receipt.wrote, false);
  assertEquals(receipt.reason, "not_confirmed");
  assertEquals(port.comments().length, 0);
  assertEquals(port.statuses().length, 0);
  db.close();
});

Deno.test("write-back: does NOT fire for a confirmed NON-actionable verdict", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  // Force a monitor verdict onto the same Signal, then confirm it.
  recordProposed(db, SIGNAL, { verdict: "monitor", rationale: "watch", basedOn: [] });
  confirmVerdict(db, SIGNAL);

  const receipt = (await writeBackSignal(db, port, SIGNAL))!;

  assertEquals(receipt.wrote, false);
  assertEquals(receipt.reason, "not_actionable");
  assertEquals(port.comments().length, 0);
  assertEquals(port.statuses().length, 0);
  db.close();
});

Deno.test("write-back: idempotent — confirming/writing twice posts comment exactly once per issue", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);

  await writeBackSignal(db, port, SIGNAL);
  const second = (await writeBackSignal(db, port, SIGNAL))!;

  // Second run posts nothing new: call count == issue count, NOT double.
  assertEquals(port.comments().length, 2);
  assertEquals(port.statuses().length, 2);
  assertEquals(second.wrote, false);
  assert(second.issues.every((r) => r.skipped));
  db.close();
});

Deno.test("write-back: Owner maps to the Linear assignee for EVERY issue", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);
  setOwner(db, SIGNAL, "alice");

  await writeBackSignal(db, port, SIGNAL);

  assertEquals(port.assignees().length, 2);
  assert(port.assignees().every((a) => a.assignee === "alice"));
  assertEquals(port.assignees().map((a) => a.issueId).sort(), ["lin_001", "lin_002"]);
  db.close();
});

Deno.test("write-back: changing the Owner re-triggers write-back; same owner is idempotent", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);

  setOwner(db, SIGNAL, "alice");
  await writeBackSignal(db, port, SIGNAL);
  assertEquals(port.assignees().length, 2); // alice x2

  // Same owner again → idempotent, no new assignee write.
  const same = (await writeBackSignal(db, port, SIGNAL))!;
  assertEquals(port.assignees().length, 2);
  assert(same.issues.every((r) => r.skipped));

  // Change owner → content_hash differs → re-fires for each issue.
  setOwner(db, SIGNAL, "bob");
  const changed = (await writeBackSignal(db, port, SIGNAL))!;
  assertEquals(port.assignees().length, 4);
  assertEquals(port.assignees().slice(2).map((a) => a.assignee), ["bob", "bob"]);
  assert(changed.issues.some((r) => !r.skipped));
  db.close();
});

Deno.test("write-back: undefined when the Signal has no verdict", async () => {
  const db = await setup();
  const port = createFixtureLinearPort();
  assertEquals(await writeBackSignal(db, port, SIGNAL), undefined);
  db.close();
});

Deno.test("write-back: engine produces actionable for this Signal (guards the fixture)", async () => {
  const db = await setup();
  const item = listTriageItems(db).find((i) => i.signalId === SIGNAL)!;
  const summary = await enrich(item, ports);
  const proposed = propose(summary, [], Date.parse("2026-06-25T00:00:00.000Z"));
  assertEquals(proposed.verdict, "actionable");
  assert(snapshotOf(summary).events === 200);
  db.close();
});
