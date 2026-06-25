import type { Db } from "../db/index.ts";
import { setSignalState } from "../signal/store.ts";
import type {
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
};

type VerdictRow = {
  readonly verdict: string;
  readonly status: string;
  readonly proposed_at: string;
  readonly confirmed_at: string | null;
  readonly rationale: string | null;
};

const now = (): string => new Date().toISOString();

const toState = (row: VerdictRow): VerdictState => ({
  verdict: row.verdict as Verdict,
  status: row.status as "proposed" | "confirmed",
  proposedAt: row.proposed_at,
  confirmedAt: row.confirmed_at,
  rationale: row.rationale,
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

// The dispatch-time metric baseline of the most recent history row — carried
// onto a confirm so the Confirmed row keeps the same baseline as the Proposed
// one it approves.
const latestSnapshot = (db: Db, signalId: string): MetricsSnapshot => {
  const row = db.prepare(
    `SELECT events_at, last_seen_at, fingerprint_at FROM verdict_history
     WHERE signal_id = ? ORDER BY at DESC, id DESC LIMIT 1`,
  ).get(signalId) as
    | { events_at: number | null; last_seen_at: string | null; fingerprint_at: string | null }
    | undefined;
  return row
    ? { events: row.events_at, lastSeen: row.last_seen_at, fingerprint: row.fingerprint_at }
    : EMPTY_SNAPSHOT;
};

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
  db.prepare(
    `INSERT INTO verdict (signal_id, verdict, status, rationale, proposed_at, confirmed_at)
     VALUES (@signal_id, @verdict, 'proposed', @rationale, @at, NULL)
     ON CONFLICT (signal_id) DO UPDATE SET
       verdict      = excluded.verdict,
       status       = 'proposed',
       rationale    = excluded.rationale,
       proposed_at  = excluded.proposed_at,
       confirmed_at = NULL`,
  ).run({
    signal_id: signalId,
    verdict: proposed.verdict,
    rationale: proposed.rationale,
    at,
  });
  appendHistory(db, signalId, proposed.verdict, "proposed", proposed.rationale, snapshot, at);
  setSignalState(db, signalId, `proposed:${proposed.verdict}`);
  return getVerdict(db, signalId)!;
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
  db.prepare(
    `UPDATE verdict SET status = 'confirmed', confirmed_at = @at WHERE signal_id = @signal_id`,
  ).run({ signal_id: signalId, at });
  const snapshot = latestSnapshot(db, signalId);
  appendHistory(db, signalId, current.verdict, "confirmed", current.rationale, snapshot, at);
  setSignalState(db, signalId, `confirmed:${current.verdict}`);
  return getVerdict(db, signalId);
};

export const getVerdict = (db: Db, signalId: string): VerdictState | undefined => {
  const row = db.prepare(
    `SELECT verdict, status, rationale, proposed_at, confirmed_at
     FROM verdict WHERE signal_id = ?`,
  ).get(signalId) as VerdictRow | undefined;
  return row ? toState(row) : undefined;
};

export const listVerdicts = (db: Db): ReadonlyMap<string, VerdictState> => {
  const rows = db.prepare(
    `SELECT signal_id, verdict, status, rationale, proposed_at, confirmed_at FROM verdict`,
  ).all() as (VerdictRow & { signal_id: string })[];
  return new Map(rows.map((r) => [r.signal_id, toState(r)]));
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
