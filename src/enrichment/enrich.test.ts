import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { listTriageItems, type TriageItem } from "../signal/store.ts";
import { createStubAnalyzer } from "../agent/stub-analyzer.ts";
import type { SentryPort } from "../sentry/port.ts";
import type { PostHogImpact, PostHogPort } from "../posthog/port.ts";
import { enrich, type EnrichmentPorts } from "./enrich.ts";
import { getEnrichment, saveEnrichment } from "./store.ts";

const mockSentry: SentryPort = {
  getIssue: (sentryIssueId) =>
    Promise.resolve({
      sentryIssueId,
      title: "Boom",
      status: "unresolved",
      category: "error",
      userCount: 99,
      events: 200,
      firstSeen: "2026-06-01T00:00:00.000Z",
      lastSeen: "2026-06-02T00:00:00.000Z",
      culprit: "svc.fn (a.ts)",
    }),
  getResource: () =>
    Promise.resolve({
      fingerprint: "fp-1",
      stacktrace: "Error: Boom\n    at svc.fn (a.ts:10:5)",
    }),
};

const mockPostHog = (impact: PostHogImpact | undefined): PostHogPort => ({
  lookupImpact: () => Promise.resolve(impact),
});

const ports = (posthog: PostHogPort): EnrichmentPorts => ({
  sentry: mockSentry,
  posthog,
  analyzer: createStubAnalyzer(),
});

const setupItems = async (): Promise<readonly TriageItem[]> => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  const items = listTriageItems(db);
  db.close();
  return items;
};

Deno.test("enrich: produces sentry metrics + root-cause text from mocked ports", async () => {
  const items = await setupItems();
  const item = items.find((i) => i.strongKey === "sentry:4509876543")!;

  const summary = await enrich(
    item,
    ports(mockPostHog({
      occurrences: 5,
      users: 3,
      sessions: 4,
      firstSeen: null,
      lastSeen: null,
    })),
  );

  assertEquals(summary.skipped, false);
  assertEquals(summary.sentry?.sentryIssueId, "4509876543");
  assertEquals(summary.sentry?.userCount, 99);
  assertEquals(summary.sentry?.events, 200);
  assert(summary.rootCause && summary.rootCause.length > 0);
  assertEquals(summary.rootCauseBy, "stub");
  assertEquals(summary.posthog?.users, 3);
});

Deno.test("enrich: PostHog absence is tolerated; summary still valid", async () => {
  const items = await setupItems();
  const item = items.find((i) => i.strongKey === "sentry:4509876543")!;

  const summary = await enrich(item, ports(mockPostHog(undefined)));

  assertEquals(summary.skipped, false);
  assertEquals(summary.posthog, null);
  assert(summary.rootCause && summary.rootCause.length > 0);
  assertEquals(summary.sentry?.sentryIssueId, "4509876543");
});

Deno.test("enrich: PostHog port throwing does not fail enrichment", async () => {
  const items = await setupItems();
  const item = items.find((i) => i.strongKey === "sentry:4509876543")!;
  const throwingPostHog: PostHogPort = {
    lookupImpact: () => Promise.reject(new Error("posthog down")),
  };

  const summary = await enrich(item, ports(throwingPostHog));

  assertEquals(summary.skipped, false);
  assertEquals(summary.posthog, null);
});

Deno.test("enrich: triage-debt Signal (no Sentry) is handled without throwing", async () => {
  const items = await setupItems();
  const debt = items.find((i) => i.isTriageDebt)!;
  assert(debt.strongKey.startsWith("linear:"));

  const summary = await enrich(debt, ports(mockPostHog(undefined)));

  assertEquals(summary.skipped, true);
  assertEquals(summary.sentry, null);
  assertEquals(summary.rootCause, null);
  assert(summary.reason && summary.reason.length > 0);
});

const countingAnalyzer = () => {
  let calls = 0;
  return {
    analyzer: {
      analyze: () => {
        calls++;
        return Promise.resolve({ rootCause: "rc", analyzedBy: "stub" as const });
      },
    },
    calls: () => calls,
  };
};

Deno.test("enrich: skips re-analysis when the metrics snapshot is unchanged", async () => {
  const items = await setupItems();
  const item = items.find((i) => i.strongKey === "sentry:4509876543")!;
  const counter = countingAnalyzer();
  const p: EnrichmentPorts = {
    sentry: mockSentry,
    posthog: mockPostHog(undefined),
    analyzer: counter.analyzer,
  };

  const first = await enrich(item, p);
  assertEquals(counter.calls(), 1);

  const second = await enrich(item, p, first);
  assertEquals(counter.calls(), 1);
  assertEquals(second, first);
});

Deno.test("enrich: re-analyses when the snapshot moved (events changed)", async () => {
  const items = await setupItems();
  const item = items.find((i) => i.strongKey === "sentry:4509876543")!;
  const counter = countingAnalyzer();
  const p: EnrichmentPorts = {
    sentry: mockSentry,
    posthog: mockPostHog(undefined),
    analyzer: counter.analyzer,
  };
  const first = await enrich(item, p);

  const movedSentry: SentryPort = {
    getIssue: (id) => mockSentry.getIssue(id).then((d) => ({ ...d, events: 999 })),
    getResource: mockSentry.getResource,
  };
  const second = await enrich(
    item,
    { ...p, sentry: movedSentry },
    first,
  );
  assertEquals(counter.calls(), 2);
  assertEquals(second.sentry?.events, 999);
});

Deno.test("enrichment store: round-trips a summary keyed by signal", async () => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  const item = listTriageItems(db).find((i) => i.strongKey === "sentry:4509876543")!;

  const summary = await enrich(item, ports(mockPostHog(undefined)));
  saveEnrichment(db, summary);

  const loaded = getEnrichment(db, item.signalId);
  assertEquals(loaded?.sentry?.sentryIssueId, "4509876543");
  assertEquals(loaded?.rootCauseBy, "stub");
  db.close();
});
