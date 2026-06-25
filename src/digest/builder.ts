import type { OverlayChange, OverlayChangeKind } from "../overlay/changes.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import type { VerdictState } from "../verdict/store.ts";
import type { OverlayIssue } from "../overlay/store.ts";

// The Digest is the scheduled output of a Pass: a DECISION WORKLIST, not a status
// dashboard. Three blocks, each internally ranked by impact × recency × SLA.
// Pure transform — no DB/I/O. The server assembles `DigestInput` from the Overlay
// (or from a PassResult) and hands it here; tests hand mocked inputs.

// --- Ranking weights (defaults; tune-later HITL) --------------------------
// The score is impact × recency × SLA, each normalised to ~[0,1] and weighted.
// Extracted as named constants so the HITL tuner (later slice) flips them without
// touching the scoring shape. Multiplicative blend, then weighted sum, keeps a
// single high factor from dominating while letting any one zero out a dead item.
export const RANKING_WEIGHTS = {
  impact: 0.5,
  recency: 0.3,
  sla: 0.2,
} as const;

// Impact normalisation: events that map ~linearly up to this ceiling, then flat.
// Users are scarcer than events, so they get a lower saturation ceiling.
const IMPACT_EVENTS_CEILING = 1000;
const IMPACT_USERS_CEILING = 200;

// Recency half-life: an item last active HALF_LIFE_HOURS ago scores 0.5 on recency.
const RECENCY_HALF_LIFE_HOURS = 24;

// --- Staleness / SLA config -----------------------------------------------
// Tune-later thresholds. Kept as a typed config so the server can source them
// from Config and tests can pass explicit values.
export type DigestConfig = {
  // An item that has sat in `proposed` for longer than this is "going stale".
  readonly stuckProposedHours: number;
  // SLA proxy: until Linear exposes a real due-date, SLA pressure is derived from
  // Linear priority + age. An item is "approaching SLA" once its age consumes
  // this fraction of the priority budget below.
  readonly slaApproachFraction: number;
  // Hours-to-deadline budget per Linear priority (1=urgent … 4=low; 0/none=lowest).
  readonly slaBudgetHoursByPriority: Readonly<Record<number, number>>;
};

export const DEFAULT_DIGEST_CONFIG: DigestConfig = {
  stuckProposedHours: 48,
  slaApproachFraction: 0.75,
  slaBudgetHoursByPriority: { 1: 24, 2: 72, 3: 168, 4: 336, 0: 336 },
};

// --- Inputs ---------------------------------------------------------------
// One assembled triage item: the Signal, its issues, current verdict + enrichment.
// This is the unit the builder routes and ranks. Weak-merge suggestions (S09) and
// aging Captured Tasks (S11) plug in alongside via the extension points below.
export type DigestItemInput = {
  readonly signalId: string;
  readonly strongKey: string;
  readonly issues: readonly OverlayIssue[];
  readonly verdict: VerdictState | null;
  readonly enrichment: EnrichmentSummary | null;
};

export type DigestInput = {
  readonly items: readonly DigestItemInput[];
  readonly changes: readonly OverlayChange[];
  readonly now: string;
  readonly config: DigestConfig;
  // S09 EXTENSION POINT: weak-merge suggestions → needs-decision block.
  // Default empty; S09 passes assembled suggestions and they rank alongside
  // proposed items. See `needsDecisionBlock`.
  readonly mergeSuggestions?: readonly MergeSuggestion[];
  // S11 EXTENSION POINT: aging Captured Tasks → going-stale block.
  // Default empty; S11 passes captured tasks past their age threshold and they
  // rank alongside stuck-proposed / approaching-SLA items. See `goingStaleBlock`.
  readonly agingCapturedTasks?: readonly AgingCapturedTask[];
};

// S09 shape — a weak-match SUGGESTION (never an auto-merge). Carries enough to
// rank (impact/recency via the same scoring), to render the suggestion, and the
// `suggestionId` the UI uses to confirm/dismiss it.
export type MergeSuggestion = {
  readonly signalId: string;
  readonly into: string;
  readonly suggestionId: number;
  readonly confidence: number;
  readonly detail: string;
  readonly at: string;
  readonly enrichment?: EnrichmentSummary | null;
};

// S11 placeholder shape — kept minimal; S11 owns the real fields.
export type AgingCapturedTask = {
  readonly signalId: string;
  readonly title: string;
  readonly ageHours: number;
  readonly createdAt: string;
};

// --- Output ---------------------------------------------------------------
export type DigestReason =
  | "proposed"
  | "regression-reopen"
  | "merge-suggestion"
  | OverlayChangeKind
  | "stuck-proposed"
  | "approaching-sla"
  | "aging-captured-task";

export type DigestEntry = {
  readonly signalId: string;
  readonly strongKey: string;
  // Why this entry is in its block (the decision/change/staleness it represents).
  readonly reason: DigestReason;
  // Human-facing one-liner of what it needs / what changed / why it's stale.
  readonly detail: string;
  // True for a reopened Regression: badged in the UI, and counted in needs-decision.
  readonly isRegression: boolean;
  readonly score: number;
  readonly verdict: VerdictState | null;
  readonly enrichment: EnrichmentSummary | null;
  readonly issues: readonly OverlayIssue[];
  readonly at: string;
  // Present only on merge-suggestion entries: the id the UI confirms/dismisses.
  readonly suggestionId?: number;
};

export type DigestBlock = {
  readonly key: "needs-decision" | "changed" | "going-stale";
  readonly title: string;
  readonly entries: readonly DigestEntry[];
};

export type Digest = {
  readonly blocks: readonly DigestBlock[];
  readonly generatedAt: string;
  // needs-decision count INCLUDES reopened regressions (re-confirmation required).
  readonly decisionCount: number;
};

// --- Scoring (pure, testable) ---------------------------------------------
const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);

const hoursBetween = (from: string, to: string): number => {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return (b - a) / 3_600_000;
};

// Impact ∈ [0,1] from enrichment metrics; max of events- and users-saturation so
// a high count on either axis registers. Absent enrichment → 0 impact.
const impactScore = (enrichment: EnrichmentSummary | null): number => {
  const events = enrichment?.sentry?.events ?? null;
  const users = enrichment?.sentry?.userCount ?? null;
  const e = events === null ? 0 : clamp01(events / IMPACT_EVENTS_CEILING);
  const u = users === null ? 0 : clamp01(users / IMPACT_USERS_CEILING);
  return Math.max(e, u);
};

// Recency ∈ [0,1] decaying from the item's last activity to `now` (exp half-life).
const recencyScore = (lastActivity: string | null, now: string): number => {
  if (!lastActivity) return 0;
  const ageHours = hoursBetween(lastActivity, now);
  if (!Number.isFinite(ageHours) || ageHours < 0) return 0;
  return clamp01(Math.pow(0.5, ageHours / RECENCY_HALF_LIFE_HOURS));
};

const topPriority = (issues: readonly OverlayIssue[]): number => {
  const set = issues
    .map((i) => i.priority)
    .filter((p): p is number => p !== null && p > 0);
  return set.length === 0 ? 0 : Math.min(...set);
};

const oldestCreatedAt = (issues: readonly OverlayIssue[]): string | null => {
  const dates = issues.map((i) => i.createdAt).filter((d) => d.length > 0).sort();
  return dates[0] ?? null;
};

// SLA pressure ∈ [0,1]: how far the item's age has eaten its priority budget.
// Proxy until Linear exposes a real due-date — see EXTENSION POINT in DigestConfig.
const slaScore = (
  issues: readonly OverlayIssue[],
  now: string,
  config: DigestConfig,
): number => {
  const created = oldestCreatedAt(issues);
  if (!created) return 0;
  const budget = config.slaBudgetHoursByPriority[topPriority(issues)] ??
    config.slaBudgetHoursByPriority[0] ?? Infinity;
  if (!Number.isFinite(budget) || budget <= 0) return 0;
  const age = hoursBetween(created, now);
  if (!Number.isFinite(age) || age < 0) return 0;
  return clamp01(age / budget);
};

// impact × recency × SLA → a single rank. Multiplicative core (any factor near 0
// suppresses the item), softened to a weighted blend so a missing axis (e.g. no
// SLA data) doesn't zero an otherwise high-impact item. Pure, deterministic.
const rankScore = (
  enrichment: EnrichmentSummary | null,
  lastActivity: string | null,
  issues: readonly OverlayIssue[],
  now: string,
  config: DigestConfig,
): number => {
  const impact = impactScore(enrichment);
  const recency = recencyScore(lastActivity, now);
  const sla = slaScore(issues, now, config);
  const w = RANKING_WEIGHTS;
  const blended = impact * w.impact + recency * w.recency + sla * w.sla;
  const multiplicative = impact * recency * sla;
  // 70% blended (robust to missing axes) + 30% multiplicative (rewards all-high).
  return 0.7 * blended + 0.3 * multiplicative;
};

const lastActivityOf = (item: DigestItemInput): string | null =>
  item.enrichment?.sentry?.lastSeen ??
    item.verdict?.proposedAt ??
    oldestCreatedAt(item.issues);

const byScoreDesc = (a: DigestEntry, b: DigestEntry): number =>
  b.score - a.score || a.signalId.localeCompare(b.signalId);

// --- Block builders -------------------------------------------------------

// Block 1 — needs your decision: every `proposed` verdict (a reopened Regression
// is `proposed`, so it lands here too) + weak-merge suggestions (S09).
// PLACEMENT/DEDUP RULE: a reopened Regression appears in BOTH blocks — badged in
// "changed" (it moved this Pass) AND counted here (re-confirmation is required).
// Dedup is WITHIN a block, never across: the two blocks answer different
// questions ("what moved" vs "what to decide"), so cross-block suppression would
// hide a required decision. Within a block, one entry per signalId.
const needsDecisionBlock = (input: DigestInput): DigestBlock => {
  const proposed = input.items
    .filter((i) => i.verdict?.status === "proposed")
    .map((i): DigestEntry => ({
      signalId: i.signalId,
      strongKey: i.strongKey,
      reason: i.verdict?.isRegression ? "regression-reopen" : "proposed",
      detail: i.verdict?.isRegression
        ? `regression — re-confirm ${i.verdict.verdict}`
        : `confirm proposed ${i.verdict?.verdict}`,
      isRegression: i.verdict?.isRegression ?? false,
      score: rankScore(i.enrichment, lastActivityOf(i), i.issues, input.now, input.config),
      verdict: i.verdict,
      enrichment: i.enrichment,
      issues: i.issues,
      at: i.verdict?.proposedAt ?? input.now,
    }));

  const suggestions = (input.mergeSuggestions ?? []).map((s): DigestEntry => ({
    signalId: s.signalId,
    strongKey: s.signalId,
    reason: "merge-suggestion",
    detail: s.detail,
    isRegression: false,
    score: rankScore(s.enrichment ?? null, s.at, [], input.now, input.config),
    verdict: null,
    enrichment: s.enrichment ?? null,
    issues: [],
    at: s.at,
    suggestionId: s.suggestionId,
  }));

  return {
    key: "needs-decision",
    title: "Needs your decision",
    entries: [...proposed, ...suggestions].sort(byScoreDesc),
  };
};

// Block 2 — changed since last Pass: the Pass's OverlayChange[]. Regressions are
// the highest-value change, so they rank on top WITHIN this block (ahead of the
// score sort), then new/escalated rank by impact × recency × SLA. The change's
// signal is looked up against assembled items for enrichment/issues so the same
// scoring applies; a change for an unknown signal still ranks (impact 0).
const CHANGE_PRIORITY: Record<OverlayChangeKind, number> = {
  regression: 0,
  escalated: 1,
  new: 2,
};

const changedBlock = (input: DigestInput): DigestBlock => {
  const bySignal = new Map(input.items.map((i) => [i.signalId, i]));
  const entries = input.changes.map((c): DigestEntry => {
    const item = bySignal.get(c.signalId);
    return {
      signalId: c.signalId,
      strongKey: item?.strongKey ?? c.signalId,
      reason: c.kind,
      detail: c.detail,
      isRegression: c.kind === "regression",
      score: rankScore(
        item?.enrichment ?? null,
        item ? lastActivityOf(item) : c.at,
        item?.issues ?? [],
        input.now,
        input.config,
      ),
      verdict: item?.verdict ?? null,
      enrichment: item?.enrichment ?? null,
      issues: item?.issues ?? [],
      at: c.at,
    };
  });
  // Regressions first, then by score within each change tier.
  entries.sort((a, b) =>
    CHANGE_PRIORITY[a.reason as OverlayChangeKind] -
      CHANGE_PRIORITY[b.reason as OverlayChangeKind] ||
    byScoreDesc(a, b)
  );
  return { key: "changed", title: "Changed since last Pass", entries };
};

// Block 3 — going stale: items stuck in `proposed` past the threshold, items
// approaching their (proxy) SLA, + aging Captured Tasks (S11). An item already in
// needs-decision can ALSO be going-stale (a long-pending proposal is both): it is
// surfaced here too, because the staleness is the reason to act now. Within this
// block, dedup by signalId keeping the strongest staleness reason.
const STALE_REASON_PRIORITY: Record<string, number> = {
  "stuck-proposed": 0,
  "approaching-sla": 1,
  "aging-captured-task": 2,
};

const goingStaleBlock = (input: DigestInput): DigestBlock => {
  const candidates: DigestEntry[] = [];

  for (const i of input.items) {
    const score = rankScore(i.enrichment, lastActivityOf(i), i.issues, input.now, input.config);
    const stuck = i.verdict?.status === "proposed" &&
      hoursBetween(i.verdict.proposedAt, input.now) >= input.config.stuckProposedHours;
    if (stuck) {
      candidates.push({
        signalId: i.signalId,
        strongKey: i.strongKey,
        reason: "stuck-proposed",
        detail: `stuck in proposed ${
          Math.floor(hoursBetween(i.verdict!.proposedAt, input.now))
        }h`,
        isRegression: i.verdict?.isRegression ?? false,
        score,
        verdict: i.verdict,
        enrichment: i.enrichment,
        issues: i.issues,
        at: i.verdict!.proposedAt,
      });
    }
    if (slaScore(i.issues, input.now, input.config) >= input.config.slaApproachFraction) {
      candidates.push({
        signalId: i.signalId,
        strongKey: i.strongKey,
        reason: "approaching-sla",
        detail: "approaching Linear SLA",
        isRegression: i.verdict?.isRegression ?? false,
        score,
        verdict: i.verdict,
        enrichment: i.enrichment,
        issues: i.issues,
        at: oldestCreatedAt(i.issues) ?? input.now,
      });
    }
  }

  for (const t of input.agingCapturedTasks ?? []) {
    candidates.push({
      signalId: t.signalId,
      strongKey: t.signalId,
      reason: "aging-captured-task",
      detail: `captured task aging ${Math.floor(t.ageHours)}h`,
      isRegression: false,
      score: recencyScore(t.createdAt, input.now) * RANKING_WEIGHTS.recency,
      verdict: null,
      enrichment: null,
      issues: [],
      at: t.createdAt,
    });
  }

  // Dedup within the block: one entry per signal, keeping the strongest reason.
  const best = new Map<string, DigestEntry>();
  for (const entry of candidates) {
    const prior = best.get(entry.signalId);
    if (
      !prior ||
      STALE_REASON_PRIORITY[entry.reason] < STALE_REASON_PRIORITY[prior.reason]
    ) {
      best.set(entry.signalId, entry);
    }
  }

  return {
    key: "going-stale",
    title: "Going stale",
    entries: [...best.values()].sort(byScoreDesc),
  };
};

// The pure assembly: PassResult inputs → three ranked blocks. A clutter-free
// worklist — an item that needs no decision, didn't change, and isn't stale never
// appears in any block.
export const build = (input: DigestInput): Digest => {
  const needsDecision = needsDecisionBlock(input);
  return {
    blocks: [needsDecision, changedBlock(input), goingStaleBlock(input)],
    generatedAt: input.now,
    decisionCount: needsDecision.entries.length,
  };
};
