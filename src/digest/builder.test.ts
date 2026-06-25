import { assertEquals } from "@std/assert";
import {
  build,
  DEFAULT_DIGEST_CONFIG,
  type DigestInput,
  type DigestItemInput,
} from "./builder.ts";
import type { OverlayChange } from "../overlay/changes.ts";
import type { VerdictState } from "../verdict/store.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import type { OverlayIssue } from "../overlay/store.ts";

const NOW = "2026-06-25T12:00:00.000Z";

const issue = (over: Partial<OverlayIssue> = {}): OverlayIssue => ({
  id: "i1",
  linearIssueId: "i1",
  identifier: "ENG-1",
  title: "boom",
  priority: 2,
  labels: [],
  status: "Todo",
  sentryLink: null,
  sentryIssueId: null,
  signalId: "sentry:S",
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const enrichment = (
  events: number | null,
  userCount: number | null,
  lastSeen: string | null,
): EnrichmentSummary => ({
  signalId: "sentry:S",
  skipped: false,
  reason: null,
  sentry: {
    sentryIssueId: "S",
    sentryLink: null,
    title: "boom",
    status: null,
    category: null,
    userCount,
    events,
    firstSeen: null,
    lastSeen,
    culprit: null,
    fingerprint: null,
  },
  stacktraceExcerpt: null,
  rootCause: null,
  rootCauseBy: null,
  posthog: null,
  enrichedAt: NOW,
});

const verdict = (over: Partial<VerdictState> = {}): VerdictState => ({
  verdict: "actionable",
  status: "proposed",
  proposedAt: NOW,
  confirmedAt: null,
  rationale: null,
  isRegression: false,
  changed: false,
  ...over,
});

const item = (over: Partial<DigestItemInput> = {}): DigestItemInput => ({
  signalId: "sentry:S",
  strongKey: "sentry:S",
  issues: [issue()],
  verdict: null,
  enrichment: null,
  ...over,
});

const baseInput = (over: Partial<DigestInput> = {}): DigestInput => ({
  items: [],
  changes: [],
  now: NOW,
  config: DEFAULT_DIGEST_CONFIG,
  ...over,
});

const blockOf = (d: ReturnType<typeof build>, key: string) =>
  d.blocks.find((b) => b.key === key)!;

// --- Block routing --------------------------------------------------------

Deno.test("routing: a proposed item lands in needs-decision", () => {
  const d = build(baseInput({
    items: [item({ signalId: "sentry:P", verdict: verdict() })],
  }));
  const nd = blockOf(d, "needs-decision");
  assertEquals(nd.entries.map((e) => e.signalId), ["sentry:P"]);
  assertEquals(nd.entries[0].reason, "proposed");
});

Deno.test("routing: a confirmed item that didn't change and isn't stale appears in NO block", () => {
  const d = build(baseInput({
    items: [item({ verdict: verdict({ status: "confirmed", confirmedAt: NOW }) })],
  }));
  assertEquals(blockOf(d, "needs-decision").entries.length, 0);
  assertEquals(blockOf(d, "changed").entries.length, 0);
  assertEquals(blockOf(d, "going-stale").entries.length, 0);
});

Deno.test("routing: new/escalated/regression changes land in changed", () => {
  const changes: OverlayChange[] = [
    { signalId: "sentry:A", kind: "new", detail: "first seen", at: NOW },
    { signalId: "sentry:B", kind: "escalated", detail: "100 → 400", at: NOW },
    { signalId: "sentry:C", kind: "regression", detail: "recurred", at: NOW },
  ];
  const d = build(baseInput({ changes }));
  const ch = blockOf(d, "changed");
  assertEquals(ch.entries.length, 3);
  assertEquals(new Set(ch.entries.map((e) => e.reason)), new Set(["new", "escalated", "regression"]));
});

Deno.test("routing: regression is highest-value within changed (ranks on top)", () => {
  // Give the new/escalated changes high-impact enrichment so only the regression
  // ordering rule (not score) can put the regression first.
  const big = enrichment(1000, 200, NOW);
  const changes: OverlayChange[] = [
    { signalId: "sentry:NEW", kind: "new", detail: "first seen", at: NOW },
    { signalId: "sentry:ESC", kind: "escalated", detail: "up", at: NOW },
    { signalId: "sentry:REG", kind: "regression", detail: "recurred", at: NOW },
  ];
  const d = build(baseInput({
    changes,
    items: [
      item({ signalId: "sentry:NEW", enrichment: big }),
      item({ signalId: "sentry:ESC", enrichment: big }),
      item({ signalId: "sentry:REG", enrichment: enrichment(1, 1, NOW) }),
    ],
  }));
  assertEquals(blockOf(d, "changed").entries[0].reason, "regression");
});

// --- Regression placement / dedup rule ------------------------------------

Deno.test("regression dedup: reopened regression is in BOTH changed and needs-decision, counted in decisionCount", () => {
  const reg = verdict({ isRegression: true, verdict: "false-positive" });
  const d = build(baseInput({
    items: [item({ signalId: "sentry:R", verdict: reg })],
    changes: [{ signalId: "sentry:R", kind: "regression", detail: "recurred", at: NOW }],
  }));
  const nd = blockOf(d, "needs-decision");
  const ch = blockOf(d, "changed");
  assertEquals(nd.entries.map((e) => e.signalId), ["sentry:R"]);
  assertEquals(nd.entries[0].reason, "regression-reopen");
  assertEquals(nd.entries[0].isRegression, true);
  assertEquals(ch.entries.map((e) => e.signalId), ["sentry:R"]);
  assertEquals(ch.entries[0].isRegression, true);
  assertEquals(d.decisionCount, 1);
});

// --- Ranking order --------------------------------------------------------

Deno.test("ranking: needs-decision orders by impact × recency × SLA", () => {
  // HIGH: many events, fresh, aged toward SLA. LOW: few events, fresh, brand new.
  const old = "2026-06-23T12:00:00.000Z"; // 48h before NOW → high SLA on P2 (72h budget)
  const high = item({
    signalId: "sentry:HIGH",
    verdict: verdict({ proposedAt: NOW }),
    enrichment: enrichment(1000, 200, NOW),
    issues: [issue({ signalId: "sentry:HIGH", priority: 1, createdAt: old })],
  });
  const low = item({
    signalId: "sentry:LOW",
    verdict: verdict({ proposedAt: NOW }),
    enrichment: enrichment(1, 1, NOW),
    issues: [issue({ signalId: "sentry:LOW", priority: 4, createdAt: NOW })],
  });
  const d = build(baseInput({ items: [low, high] }));
  assertEquals(
    blockOf(d, "needs-decision").entries.map((e) => e.signalId),
    ["sentry:HIGH", "sentry:LOW"],
  );
});

Deno.test("ranking: recency decays older last-activity below fresher", () => {
  const fresh = item({
    signalId: "sentry:FRESH",
    verdict: verdict(),
    enrichment: enrichment(500, 100, NOW),
  });
  const stale = item({
    signalId: "sentry:STALE",
    verdict: verdict(),
    enrichment: enrichment(500, 100, "2026-06-20T12:00:00.000Z"), // 5 days old
  });
  const d = build(baseInput({ items: [stale, fresh] }));
  assertEquals(
    blockOf(d, "needs-decision").entries.map((e) => e.signalId),
    ["sentry:FRESH", "sentry:STALE"],
  );
});

// --- Staleness inputs -----------------------------------------------------

Deno.test("staleness: an item stuck in proposed past the threshold lands in going-stale", () => {
  const old = "2026-06-22T12:00:00.000Z"; // 72h before NOW, threshold 48h
  const d = build(baseInput({
    items: [item({ signalId: "sentry:STUCK", verdict: verdict({ proposedAt: old }) })],
  }));
  const gs = blockOf(d, "going-stale");
  assertEquals(gs.entries.map((e) => e.signalId), ["sentry:STUCK"]);
  assertEquals(gs.entries[0].reason, "stuck-proposed");
});

Deno.test("staleness: a fresh proposed item is NOT going-stale", () => {
  const d = build(baseInput({
    items: [item({ verdict: verdict({ proposedAt: NOW }) })],
  }));
  assertEquals(blockOf(d, "going-stale").entries.length, 0);
});

Deno.test("staleness: an item approaching its SLA lands in going-stale", () => {
  // P1 budget 24h, approach fraction 0.75 → needs ≥18h old. Use 20h.
  const old = "2026-06-24T16:00:00.000Z";
  const d = build(baseInput({
    items: [item({
      signalId: "sentry:SLA",
      verdict: verdict({ status: "confirmed", confirmedAt: NOW }),
      issues: [issue({ signalId: "sentry:SLA", priority: 1, createdAt: old })],
    })],
  }));
  const gs = blockOf(d, "going-stale");
  assertEquals(gs.entries.map((e) => e.signalId), ["sentry:SLA"]);
  assertEquals(gs.entries[0].reason, "approaching-sla");
});

Deno.test("staleness: dedup keeps the strongest reason (stuck-proposed over approaching-sla)", () => {
  const old = "2026-06-22T12:00:00.000Z"; // stuck (72h) AND old enough for SLA on P1
  const d = build(baseInput({
    items: [item({
      signalId: "sentry:BOTH",
      verdict: verdict({ proposedAt: old }),
      issues: [issue({ signalId: "sentry:BOTH", priority: 1, createdAt: old })],
    })],
  }));
  const gs = blockOf(d, "going-stale");
  assertEquals(gs.entries.length, 1);
  assertEquals(gs.entries[0].reason, "stuck-proposed");
});

// --- Extension points -----------------------------------------------------

Deno.test("extension: weak-merge suggestions (S09) appear in needs-decision", () => {
  const d = build(baseInput({
    mergeSuggestions: [
      {
        signalId: "sentry:M",
        into: "sentry:S",
        suggestionId: 1,
        confidence: 0.8,
        detail: "merge?",
        at: NOW,
      },
    ],
  }));
  const nd = blockOf(d, "needs-decision");
  assertEquals(nd.entries.map((e) => e.reason), ["merge-suggestion"]);
});

Deno.test("extension: aging Captured Tasks (S11) appear in going-stale", () => {
  const d = build(baseInput({
    agingCapturedTasks: [
      { signalId: "task:1", title: "follow up", ageHours: 100, createdAt: NOW },
    ],
  }));
  const gs = blockOf(d, "going-stale");
  assertEquals(gs.entries.map((e) => e.reason), ["aging-captured-task"]);
});
