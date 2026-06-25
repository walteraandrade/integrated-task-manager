import type { Db } from "../db/index.ts";
import { setSignalState } from "../signal/store.ts";
import { dataMoved, detectRegression, VERDICTS } from "./engine.ts";
import type {
  CurrentMetrics,
  MetricsSnapshot,
  ProposedVerdict,
  Verdict,
  VerdictHistoryEntry,
} from "./engine.ts";

const EMPTY_SNAPSHOT: MetricsSnapshot = { events: null, lastSeen: null, fingerprint: null };

export type VerdictState = {
  readonly verdict: Verdict;
  readonly status: "proposed" | "confirmed";
  readonly proposedAt: string;
  readonly confirmedAt: string | null;
  readonly rationale: string | null;
  readonly isRegression: boolean;
  readonly changed: boolean;
};

type VerdictRow = {
  readonly verdict: string;
  readonly status: string;
  readonly proposed_at: string;
  readonly confirmed_at: string | null;
  readonly rationale: string | null;
  readonly is_regression: number;
  readonly changed: number;
};

const now = (): string => new Date().toISOString();

const toState = (row: VerdictRow): VerdictState => ({
  verdict: row.verdict as Verdict,
  status: row.status as "proposed" | "confirmed",
  proposedAt: row.proposed_at,
  confirmedAt: row.confirmed_at,
  rationale: row.rationale,
  isRegression: row.is_regression === 1,
  changed: row.changed === 1,
});

const appendHistory = (
  db: Db,
  signalId: string,
  verdict: Verdict,
  status: "proposed" | "confirmed",
  rationale: string | null,
  snapshot: MetricsSnapshot,
  at: string,
): void => {
  db.prepare(
    `INSERT INTO verdict_history
       (signal_id, verdict, status, rationale, events_at, last_seen_at, fingerprint_at, at)
     VALUES
       (@signal_id, @verdict, @status, @rationale, @events_at, @last_seen_at, @fingerprint_at, @at)`,
  ).run({
    signal_id: signalId,
    verdict,
    status,
    rationale,
    events_at: snapshot.events,
    last_seen_at: snapshot.lastSeen,
    fingerprint_at: snapshot.fingerprint,
    at,
  });
};

// The dispatch-time metric baseline of the most recent history row, or null when
// there is none. Callers that need a concrete baseline (confirm carry-over) fall
// back to EMPTY_SNAPSHOT; the `changed` check treats null as "no prior to move".
const priorSnapshot = (db: Db, signalId: string): MetricsSnapshot | null => {
  const row = db.prepare(
    `SELECT events_at, last_seen_at, fingerprint_at FROM verdict_history
     WHERE signal_id = ? ORDER BY at DESC, id DESC LIMIT 1`,
  ).get(signalId) as
    | { events_at: number | null; last_seen_at: string | null; fingerprint_at: string | null }
    | undefined;
  return row
    ? { events: row.events_at, lastSeen: row.last_seen_at, fingerprint: row.fingerprint_at }
    : null;
};

const latestSnapshot = (db: Db, signalId: string): MetricsSnapshot =>
  priorSnapshot(db, signalId) ?? EMPTY_SNAPSHOT;

// Records a Proposed Verdict with NO external side effects. Replaces any prior
// row (re-proposing on a Pass): a fresh proposal resets status to 'proposed' and
// clears confirmed_at — recomputation must not carry a stale confirmation. The
// prior verdict is preserved in verdict_history (S07 reads it), each row keeping
// a dispatch-time metric snapshot as the regression baseline.
export const recordProposed = (
  db: Db,
  signalId: string,
  proposed: ProposedVerdict,
  snapshot: MetricsSnapshot = EMPTY_SNAPSHOT,
): VerdictState => {
  const at = now();
  // `changed`: did the underlying metrics move vs the last recorded snapshot?
  // No prior history → no move. Pure compare in the engine.
  const changed = dataMoved(priorSnapshot(db, signalId), snapshot);
  db.prepare(
    `INSERT INTO verdict
       (signal_id, verdict, status, rationale, proposed_at, confirmed_at, is_regression, changed)
     VALUES (@signal_id, @verdict, 'proposed', @rationale, @at, NULL, 0, @changed)
     ON CONFLICT (signal_id) DO UPDATE SET
       verdict      = excluded.verdict,
       status       = 'proposed',
       rationale    = excluded.rationale,
       proposed_at  = excluded.proposed_at,
       confirmed_at = NULL,
       changed      = excluded.changed`,
  ).run({
    signal_id: signalId,
    verdict: proposed.verdict,
    rationale: proposed.rationale,
    at,
    changed: changed ? 1 : 0,
  });
  appendHistory(db, signalId, proposed.verdict, "proposed", proposed.rationale, snapshot, at);
  setSignalState(db, signalId, `proposed:${proposed.verdict}`);
  return getVerdict(db, signalId)!;
};

// Lead-only manual override. UNLIKE an Owner change, a manual override IS a
// re-triage: it records a human-authored PROPOSED verdict, which (via
// recordProposed) resets any prior `confirmed` back to `proposed`, clears
// confirmed_at, and appends to verdict_history with the current metrics
// snapshot. NO external write — the lead must still Confirm, keeping the
// proposed→confirmed gate the single path to Linear. "duplicate" is structural
// (Signal model) and is rejected; the verdict must be in the taxonomy.
//
// There is intentionally NO automated caller (Pass/enrichment/engine never
// override) — same discipline as Owner.
export const overrideVerdict = (
  db: Db,
  signalId: string,
  verdict: Verdict,
  rationale?: string,
  snapshot: MetricsSnapshot = EMPTY_SNAPSHOT,
): VerdictState => {
  if (!(VERDICTS as readonly string[]).includes(verdict)) {
    throw new Error(`invalid verdict: ${verdict}`);
  }
  if ((verdict as string) === "duplicate") {
    throw new Error("'duplicate' is structural (Signal model), not a manual verdict");
  }
  const proposed: ProposedVerdict = {
    verdict,
    rationale: rationale && rationale.trim().length > 0
      ? rationale
      : "Manual override by lead",
    basedOn: ["manual-override"],
  };
  return recordProposed(db, signalId, proposed, snapshot);
};

// Flips proposed → confirmed. This is the ONLY path that records a Confirmed
// Verdict; still NO external write (S05 acts on confirmed actionable). Idempotent:
// confirming an already-confirmed verdict is a no-op (no double history entry,
// confirmed_at preserved).
export const confirmVerdict = (db: Db, signalId: string): VerdictState | undefined => {
  const current = getVerdict(db, signalId);
  if (!current) return undefined;
  if (current.status === "confirmed") return current;

  const at = now();
  // Re-confirmation is a fresh standing decision: clear is_regression. The flag
  // belongs to the PENDING reopen, not the confirmed verdict — otherwise a row
  // re-confirmed after a regression would stay flagged forever and a second
  // quiet→recur cycle could never re-trip detectRegression's guard.
  db.prepare(
    `UPDATE verdict SET status = 'confirmed', confirmed_at = @at, is_regression = 0
     WHERE signal_id = @signal_id`,
  ).run({ signal_id: signalId, at });
  const snapshot = latestSnapshot(db, signalId);
  appendHistory(db, signalId, current.verdict, "confirmed", current.rationale, snapshot, at);
  setSignalState(db, signalId, `confirmed:${current.verdict}`);
  return getVerdict(db, signalId);
};

export const getVerdict = (db: Db, signalId: string): VerdictState | undefined => {
  const row = db.prepare(
    `SELECT verdict, status, rationale, proposed_at, confirmed_at, is_regression, changed
     FROM verdict WHERE signal_id = ?`,
  ).get(signalId) as VerdictRow | undefined;
  return row ? toState(row) : undefined;
};

export const listVerdicts = (db: Db): ReadonlyMap<string, VerdictState> => {
  const rows = db.prepare(
    `SELECT signal_id, verdict, status, rationale, proposed_at, confirmed_at, is_regression, changed
     FROM verdict`,
  ).all() as (VerdictRow & { signal_id: string })[];
  return new Map(rows.map((r) => [r.signal_id, toState(r)]));
};

// Auto-reopen a recurring dispatched verdict to 'proposed' with the regression
// flag — the prior decision STAYS in verdict_history as context, and NOTHING is
// written to Linear (no write-back call here; the human re-confirms first).
//
// Idempotent: only fires when the standing verdict is a CONFIRMED dispatched one
// that detectRegression flags as recurring. Once reopened it is 'proposed' with
// is_regression=1, so the guard below short-circuits on every later Pass — no
// duplicate history, no repeated reopen.
export const reopenAsRegression = (
  db: Db,
  signalId: string,
  current: CurrentMetrics,
): VerdictState | undefined => {
  const state = getVerdict(db, signalId);
  if (!state) return undefined;
  if (state.isRegression) return state; // already reopened, awaiting re-confirm
  if (state.status !== "confirmed") return state; // only a standing decision reopens

  const history = getVerdictHistory(db, signalId);
  const regression = detectRegression(history, current);
  if (!regression.isRegression) return state;

  const at = now();
  const rationale = regression.reason;
  db.prepare(
    `UPDATE verdict SET
       status = 'proposed', confirmed_at = NULL, is_regression = 1, changed = 1,
       rationale = @rationale, proposed_at = @at
     WHERE signal_id = @signal_id`,
  ).run({ signal_id: signalId, rationale, at });
  appendHistory(db, signalId, state.verdict, "proposed", rationale, current, at);
  setSignalState(db, signalId, `proposed:${state.verdict}`);
  return getVerdict(db, signalId);
};

export const getVerdictHistory = (
  db: Db,
  signalId: string,
): readonly VerdictHistoryEntry[] => {
  const rows = db.prepare(
    `SELECT verdict, status, rationale, events_at, last_seen_at, fingerprint_at, at
     FROM verdict_history WHERE signal_id = ? ORDER BY at, id`,
  ).all(signalId) as {
    verdict: string;
    status: string;
    rationale: string | null;
    events_at: number | null;
    last_seen_at: string | null;
    fingerprint_at: string | null;
    at: string;
  }[];
  return rows.map((r) => ({
    verdict: r.verdict as Verdict,
    status: r.status as "proposed" | "confirmed",
    rationale: r.rationale,
    snapshot: {
      events: r.events_at,
      lastSeen: r.last_seen_at,
      fingerprint: r.fingerprint_at,
    },
    at: r.at,
  }));
};
