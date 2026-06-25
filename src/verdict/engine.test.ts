import { assert, assertEquals } from "@std/assert";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import { propose, type VerdictHistoryEntry, VERDICTS } from "./engine.ts";

const NOW = Date.parse("2026-06-25T00:00:00.000Z");

type SentryOverride = Partial<NonNullable<EnrichmentSummary["sentry"]>> | null;

const baseSentry = (over: Partial<NonNullable<EnrichmentSummary["sentry"]>>) => ({
  sentryIssueId: "1",
  sentryLink: null,
  title: "Boom",
  status: "unresolved",
  category: "error",
  userCount: 0,
  events: 0,
  firstSeen: null,
  lastSeen: "2026-06-24T00:00:00.000Z",
  culprit: null,
  fingerprint: null,
  ...over,
});

const enrichment = (
  over: Omit<Partial<EnrichmentSummary>, "sentry"> & { sentry?: SentryOverride } = {},
): EnrichmentSummary => {
  const { sentry, ...rest } = over;
  return {
    signalId: "sentry:1",
    skipped: false,
    reason: null,
    sentry: sentry === null ? null : baseSentry(sentry ?? {}),
    stacktraceExcerpt: null,
    rootCause: null,
    rootCauseBy: null,
    posthog: null,
    enrichedAt: NOW.toString(),
    ...rest,
  };
};

Deno.test("propose: user impact yields actionable, deterministically", () => {
  const e = enrichment({ sentry: { userCount: 42, events: 100 }, rootCause: "null deref" });
  const result = propose(e, [], NOW);
  assertEquals(result.verdict, "actionable");
  assert(result.rationale.includes("42"));
  assert(result.basedOn.includes("userCount"));
});

Deno.test("propose: stale when last seen far in the past", () => {
  const e = enrichment({
    sentry: { userCount: 5, lastSeen: "2026-04-01T00:00:00.000Z" },
  });
  const result = propose(e, [], NOW);
  assertEquals(result.verdict, "stale");
  assert(result.basedOn.includes("age"));
});

Deno.test("propose: Users:0 with events is NOT auto false-positive — monitor instead", () => {
  const e = enrichment({ sentry: { userCount: 0, events: 50 } });
  const result = propose(e, [], NOW);
  assertEquals(result.verdict, "monitor");
  assert(result.verdict !== "false-positive");
});

Deno.test("propose: weak signal (no users, no events) → needs-info", () => {
  const e = enrichment({ sentry: { userCount: 0, events: 0 } });
  const result = propose(e, [], NOW);
  assertEquals(result.verdict, "needs-info");
});

Deno.test("propose: skipped/no-sentry enrichment → needs-info", () => {
  const e = enrichment({ skipped: true, reason: "no Sentry ref", sentry: null });
  const result = propose(e, [], NOW);
  assertEquals(result.verdict, "needs-info");
  assert(result.basedOn.includes("skipped"));
});

Deno.test("propose: no manual 'duplicate' verdict exists anywhere in the taxonomy", () => {
  assertEquals(VERDICTS.includes("duplicate" as never), false);
  // Exhaustive sweep across plausible inputs never yields 'duplicate'.
  const cases: EnrichmentSummary[] = [
    enrichment({ sentry: { userCount: 100, events: 100 } }),
    enrichment({ sentry: { userCount: 0, events: 0 } }),
    enrichment({ sentry: { userCount: 0, events: 99 } }),
    enrichment({ sentry: { userCount: 1, lastSeen: "2026-01-01T00:00:00.000Z" } }),
    enrichment({ skipped: true, sentry: null }),
  ];
  for (const c of cases) {
    assert(propose(c, [], NOW).verdict !== ("duplicate" as never));
  }
});

Deno.test("propose: is pure — returns a value, mutates no input", () => {
  const e = enrichment({ sentry: { userCount: 10 } });
  const history: VerdictHistoryEntry[] = [
    {
      verdict: "false-positive",
      status: "confirmed",
      rationale: "no impact at dispatch",
      snapshot: { events: 12, lastSeen: "2026-05-01T00:00:00.000Z", fingerprint: "fp-1" },
      at: "2026-05-01T00:00:00.000Z",
    },
  ];
  const snapshot = JSON.stringify({ e, history });
  propose(e, history, NOW);
  propose(e, history, NOW);
  assertEquals(JSON.stringify({ e, history }), snapshot);
});

Deno.test("propose: deterministic — same inputs give same output", () => {
  const e = enrichment({ sentry: { userCount: 7, events: 12 } });
  assertEquals(propose(e, [], NOW), propose(e, [], NOW));
});
