import type { EnrichmentSummary } from "../enrichment/summary.ts";

// Starter taxonomy (generic; tuned later). "duplicate" is intentionally absent:
// duplication is structural via the Signal model, never a manual verdict.
export const VERDICTS = [
  "actionable",
  "false-positive",
  "stale",
  "monitor",
  "wontfix",
  "needs-info",
] as const;

export type Verdict = (typeof VERDICTS)[number];

// A dispatch-time snapshot of the Signal's key metrics, captured on each verdict
// transition. S07 compares this baseline against current enrichment to tell
// "active again after going quiet" apart from "never stopped".
export type MetricsSnapshot = {
  readonly events: number | null;
  readonly lastSeen: string | null;
  readonly fingerprint: string | null;
};

// A prior Verdict on this Signal, kept as context. Shape is forward-looking for
// S07 regression detection: a previously-dispatched verdict recurring is read
// off this history, with `snapshot` as the baseline to diff against.
export type VerdictHistoryEntry = {
  readonly verdict: Verdict;
  readonly status: "proposed" | "confirmed";
  readonly rationale: string | null;
  readonly snapshot: MetricsSnapshot;
  readonly at: string;
};

export const snapshotOf = (enrichment: EnrichmentSummary): MetricsSnapshot => ({
  events: enrichment.sentry?.events ?? null,
  lastSeen: enrichment.sentry?.lastSeen ?? null,
  fingerprint: enrichment.sentry?.fingerprint ?? null,
});

export type ProposedVerdict = {
  readonly verdict: Verdict;
  readonly rationale: string;
  // The enrichment fields the decision keyed on, so the UI can show "why".
  readonly basedOn: readonly string[];
};

const STALE_AFTER_DAYS = 30;

const daysSince = (iso: string | null, now: number): number | null => {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  return (now - then) / 86_400_000;
};

// Pure: no DB, no I/O, no clock dependency except an injectable `now` for
// determinism. Returns a value and touches nothing external.
export const propose = (
  enrichment: EnrichmentSummary,
  history: readonly VerdictHistoryEntry[] = [],
  now: number = Date.now(),
): ProposedVerdict => {
  if (enrichment.skipped || !enrichment.sentry) {
    return {
      verdict: "needs-info",
      rationale: enrichment.reason
        ? `Not enough context to decide: ${enrichment.reason}`
        : "No enrichment available — cannot decide without Sentry context.",
      basedOn: ["skipped"],
    };
  }

  const s = enrichment.sentry;
  const users = s.userCount;
  const events = s.events;
  const age = daysSince(s.lastSeen, now);
  const basedOn: string[] = ["userCount", "events", "lastSeen"];
  if (enrichment.rootCause) basedOn.push("rootCause");

  // Aging: not seen in a long while → stale (revisit candidate, not a hard kill).
  if (age !== null && age > STALE_AFTER_DAYS) {
    return {
      verdict: "stale",
      rationale: `Last seen ${
        Math.round(age)
      }d ago (> ${STALE_AFTER_DAYS}d); likely no longer occurring.`,
      basedOn: [...basedOn, "age"],
    };
  }

  // Real user impact → actionable.
  if (users !== null && users > 0) {
    return {
      verdict: "actionable",
      rationale: `Affecting ${users} user${users === 1 ? "" : "s"}` +
        (events !== null ? ` across ${events} events` : "") +
        (enrichment.rootCause ? "; root cause identified." : "."),
      basedOn,
    };
  }

  // Users:0 is ambiguous — backend errors legitimately affect 0 users. Never
  // auto-decide false-positive here; lean to monitor/needs-info and let the
  // human be the real gate.
  if (users === 0 && events !== null && events > 0) {
    return {
      verdict: "monitor",
      rationale:
        `0 users but ${events} events — ambiguous (backend errors can have 0 users). Watch before dispatching.`,
      basedOn,
    };
  }

  return {
    verdict: "needs-info",
    rationale: "Signal too weak to decide (no user impact and no event volume).",
    basedOn,
  };
};
