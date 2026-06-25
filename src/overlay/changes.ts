import type { Db } from "../db/index.ts";

// Change-detection over the Overlay: what moved since a given point in time.
// `kind` is the open taxonomy of Overlay changes; S07 plugs "regression" in
// here (a Signal whose Verdict went quiet and recurs) — see the seam below.
export type OverlayChangeKind = "new" | "escalated" | "regression";

export type OverlayChange = {
  readonly signalId: string;
  readonly kind: OverlayChangeKind;
  readonly detail: string;
  readonly at: string;
};

type SignalRow = {
  readonly strong_key: string;
  readonly created_at: string;
};

type ImpactRow = {
  readonly signal_id: string;
  readonly events_now: number | null;
  readonly events_before: number | null;
  readonly at: string;
};

// A Signal first seen after `since` — never surfaced in a prior Pass.
const newSignals = (db: Db, since: string): readonly OverlayChange[] => {
  const rows = db.prepare(
    `SELECT strong_key, created_at FROM signal WHERE created_at > ? ORDER BY created_at, strong_key`,
  ).all(since) as SignalRow[];
  return rows.map((r) => ({
    signalId: r.strong_key,
    kind: "new" as const,
    detail: "first seen this pass",
    at: r.created_at,
  }));
};

// A Signal whose impact (Sentry events) grew since `since`. The baseline is the
// most recent verdict_history snapshot taken at-or-before `since`; "now" is the
// latest snapshot after it. Growth → escalation. Pure query + numeric compare;
// no I/O, so it is the unit-tested surface for the Overlay store (CRUD is not).
const escalatedSignals = (db: Db, since: string): readonly OverlayChange[] => {
  const rows = db.prepare(
    `SELECT
       h.signal_id AS signal_id,
       (SELECT events_at FROM verdict_history
          WHERE signal_id = h.signal_id AND events_at IS NOT NULL
          ORDER BY at DESC, id DESC LIMIT 1) AS events_now,
       (SELECT events_at FROM verdict_history
          WHERE signal_id = h.signal_id AND events_at IS NOT NULL AND at <= ?
          ORDER BY at DESC, id DESC LIMIT 1) AS events_before,
       (SELECT at FROM verdict_history
          WHERE signal_id = h.signal_id AND events_at IS NOT NULL
          ORDER BY at DESC, id DESC LIMIT 1) AS at
     FROM verdict_history h
     GROUP BY h.signal_id`,
  ).all(since) as ImpactRow[];

  return rows
    .filter((r) =>
      r.events_now !== null && r.events_before !== null && r.events_now > r.events_before
    )
    .map((r) => ({
      signalId: r.signal_id,
      kind: "escalated" as const,
      detail: `events ${r.events_before} → ${r.events_now}`,
      at: r.at,
    }));
};

// --- S07 SEAM -------------------------------------------------------------
// Regression detection is decided in the Verdict Engine (detectRegression) and
// persisted by reopenAsRegression, which reopens a recurring confirmed dispatch
// to 'proposed' carrying is_regression. Here we just report those reopens that
// happened since `since`: a verdict flagged is_regression whose reopen
// (proposed_at) is newer than the last Pass. Pure query + filter, like above.
type RegressionRow = {
  readonly signal_id: string;
  readonly rationale: string | null;
  readonly proposed_at: string;
};

const regressedSignals = (db: Db, since: string): readonly OverlayChange[] => {
  const rows = db.prepare(
    `SELECT signal_id, rationale, proposed_at
     FROM verdict
     WHERE is_regression = 1 AND status = 'proposed' AND proposed_at > ?
     ORDER BY proposed_at, signal_id`,
  ).all(since) as RegressionRow[];
  return rows.map((r) => ({
    signalId: r.signal_id,
    kind: "regression" as const,
    detail: r.rationale ?? "dispatched verdict recurring",
    at: r.proposed_at,
  }));
};
// --------------------------------------------------------------------------

export const diffSince = (db: Db, since: string): readonly OverlayChange[] => [
  ...newSignals(db, since),
  ...escalatedSignals(db, since),
  ...regressedSignals(db, since),
];
