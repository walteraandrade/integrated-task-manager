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
import type { Db } from "../db/index.ts";
import { listTriageItems } from "../signal/store.ts";
import { proposeVerdict } from "../verdict/service.ts";
import { confirmVerdict, getVerdict, recordProposed } from "../verdict/store.ts";
import { getOwner, setOwner } from "./store.ts";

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

const makeActionable = (db: Db) => {
  proposeVerdict(db, SIGNAL);
  confirmVerdict(db, SIGNAL);
};

Deno.test("owner: lead can set an Owner on an actionable item", async () => {
  const db = await setup();
  makeActionable(db);

  const outcome = setOwner(db, SIGNAL, "alice");

  assert(outcome.ok);
  assertEquals(getOwner(db, SIGNAL), "alice");
  db.close();
});

Deno.test("owner: setting on a NON-actionable item is rejected, owner stays null", async () => {
  const db = await setup();
  recordProposed(db, SIGNAL, { verdict: "monitor", rationale: "watch", basedOn: [] });
  confirmVerdict(db, SIGNAL);

  const outcome = setOwner(db, SIGNAL, "alice");

  assert(!outcome.ok);
  assertEquals(outcome.reason, "not_actionable");
  assertEquals(getOwner(db, SIGNAL), null);
  db.close();
});

Deno.test("owner: a Pass NEVER auto-assigns an Owner (stays null)", async () => {
  const db = await setup();
  // The whole proposal+confirmation flow runs; no automated path sets owner.
  makeActionable(db);
  assertEquals(getOwner(db, SIGNAL), null);
  db.close();
});

Deno.test("owner: changing the Owner does NOT alter the Verdict or its confirmed status", async () => {
  const db = await setup();
  makeActionable(db);
  const before = getVerdict(db, SIGNAL)!;

  setOwner(db, SIGNAL, "alice");
  setOwner(db, SIGNAL, "bob");

  const after = getVerdict(db, SIGNAL)!;
  assertEquals(after.verdict, before.verdict);
  assertEquals(after.status, "confirmed");
  assertEquals(after.confirmedAt, before.confirmedAt);
  assertEquals(after.proposedAt, before.proposedAt);
  db.close();
});

Deno.test("owner: clearing with null unsets it", async () => {
  const db = await setup();
  makeActionable(db);
  setOwner(db, SIGNAL, "alice");

  const outcome = setOwner(db, SIGNAL, null);

  assert(outcome.ok);
  assertEquals(getOwner(db, SIGNAL), null);
  db.close();
});
