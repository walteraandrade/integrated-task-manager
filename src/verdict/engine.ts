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

// Verdicts that "dispatch" a Signal out of the triage queue. A Regression is a
// recurrence of one of these — never of an `actionable`/`monitor`/`needs-info`.
export const DISPATCHED_VERDICTS = ["false-positive", "wontfix", "stale"] as const;
export type DispatchedVerdict = (typeof DISPATCHED_VERDICTS)[number];

const isDispatched = (v: Verdict): v is DispatchedVerdict =>
  (DISPATCHED_VERDICTS as readonly Verdict[]).includes(v);

// The current metrics a recurrence is judged against (a thin view of enrichment).
export type CurrentMetrics = MetricsSnapshot;

export const metricsOf = (enrichment: EnrichmentSummary): CurrentMetrics => snapshotOf(enrichment);

export type RegressionVerdict = {
  readonly isRegression: boolean;
  readonly reason: string | null;
  // The dispatched verdict that recurred (so the reopen rationale can cite it).
  readonly priorVerdict: DispatchedVerdict | null;
  readonly priorAt: string | null;
};

const NOT_REGRESSION: RegressionVerdict = {
  isRegression: false,
  reason: null,
  priorVerdict: null,
  priorAt: null,
};

// The latest CONFIRMED dispatched verdict — the human's standing decision the
// recurrence would overturn. Proposed-only history never gates a regression
// (only confirmed decisions are dispatches worth reopening).
const lastConfirmedDispatch = (
  history: readonly VerdictHistoryEntry[],
): VerdictHistoryEntry | null => {
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.status === "confirmed" && isDispatched(h.verdict)) return h;
  }
  return null;
};

const QUIET_GAP_DAYS = 7;

// Was the Signal already quiet at dispatch time? i.e. its last activity predates
// the dispatch by more than QUIET_GAP_DAYS. This is the discriminator that keeps
// a perpetually-firing `wontfix` (lastSeen ≈ dispatch time) from tripping a
// regression every Pass: only a baseline that had GONE QUIET can come back.
// Note: a null/unparseable baseline lastSeen returns false → never regresses.
// Without a timestamp we cannot prove "quiet", so we conservatively decline
// (accepted false-negative — err toward not-reopening, like Signal not-merging).
const wasQuietAtDispatch = (baseline: VerdictHistoryEntry): boolean => {
  const gap = daysSince(baseline.snapshot.lastSeen, Date.parse(baseline.at));
  return gap !== null && gap > QUIET_GAP_DAYS;
};

// Event-count growth is only a reliable recurrence signal when the fingerprint is
// unchanged: a different fingerprint makes count comparison meaningless (it is a
// different error), so we never lean on it across a fingerprint change.
const grewEventsSameFingerprint = (
  base: MetricsSnapshot,
  current: CurrentMetrics,
): boolean =>
  base.fingerprint === current.fingerprint &&
  base.events !== null && current.events !== null && current.events > base.events;

// Is the Signal active AGAIN now — fresh activity after the dispatch baseline?
// `lastSeen` advancing past the dispatch time means it fired again; otherwise a
// same-fingerprint event-count growth. (A fingerprint change after going quiet
// still surfaces via the lastSeen advance — recurrence of the dispatched cluster.)
const activeAgainSince = (
  baseline: VerdictHistoryEntry,
  current: CurrentMetrics,
): boolean => {
  const dispatchedAt = Date.parse(baseline.at);
  const curLast = current.lastSeen ? Date.parse(current.lastSeen) : NaN;
  const firedAgain = !Number.isNaN(curLast) && curLast > dispatchedAt;
  return firedAgain || grewEventsSameFingerprint(baseline.snapshot, current);
};

// Pure: a Regression is a previously-dispatched (confirmed) verdict whose
// dispatch baseline had gone quiet, now showing fresh activity. "Active again
// after going quiet" — NOT "never stopped". No DB, no clock.
export const detectRegression = (
  history: readonly VerdictHistoryEntry[],
  current: CurrentMetrics,
): RegressionVerdict => {
  const baseline = lastConfirmedDispatch(history);
  if (!baseline) return NOT_REGRESSION;
  if (!wasQuietAtDispatch(baseline)) return NOT_REGRESSION;
  if (!activeAgainSince(baseline, current)) return NOT_REGRESSION;

  const base = baseline.snapshot;
  const detail = grewEventsSameFingerprint(base, current)
    ? `events ${base.events} → ${current.events} after going quiet`
    : `recurring (last seen ${current.lastSeen}) after dispatch ${baseline.at}`;
  return {
    isRegression: true,
    reason: `Recurrence of confirmed ${baseline.verdict}: ${detail}`,
    priorVerdict: baseline.verdict as DispatchedVerdict,
    priorAt: baseline.at,
  };
};

// Pure: did the underlying data move since the last recorded snapshot? Drives the
// `changed` flag on a re-proposed verdict. A null-vs-null on every field is "no
// move"; any differing metric is a move.
export const dataMoved = (
  last: MetricsSnapshot | null,
  current: CurrentMetrics,
): boolean => {
  if (!last) return false;
  return last.events !== current.events ||
    last.lastSeen !== current.lastSeen ||
    last.fingerprint !== current.fingerprint;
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
