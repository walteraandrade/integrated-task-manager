import type { Db } from "../db/index.ts";

export type PassStatus = "success" | "failed";

export type PassCounts = {
  readonly signals: number;
  readonly enriched: number;
  readonly proposed: number;
  readonly changes: number;
};

export type PassRecord = {
  readonly id: number;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly status: PassStatus;
  readonly counts: PassCounts;
  readonly summary: string | null;
  readonly error: string | null;
};

type PassRow = {
  readonly id: number;
  readonly started_at: string;
  readonly finished_at: string | null;
  readonly status: string;
  readonly signals: number;
  readonly enriched: number;
  readonly proposed: number;
  readonly changes: number;
  readonly summary: string | null;
  readonly error: string | null;
};

const toRecord = (row: PassRow): PassRecord => ({
  id: row.id,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
  status: row.status as PassStatus,
  counts: {
    signals: row.signals,
    enriched: row.enriched,
    proposed: row.proposed,
    changes: row.changes,
  },
  summary: row.summary,
  error: row.error,
});

export const recordPass = (
  db: Db,
  pass: Omit<PassRecord, "id">,
): PassRecord => {
  const info = db.prepare(
    `INSERT INTO pass
       (started_at, finished_at, status, signals, enriched, proposed, changes, summary, error)
     VALUES
       (@started_at, @finished_at, @status, @signals, @enriched, @proposed, @changes, @summary, @error)`,
  ).run({
    started_at: pass.startedAt,
    finished_at: pass.finishedAt,
    status: pass.status,
    signals: pass.counts.signals,
    enriched: pass.counts.enriched,
    proposed: pass.counts.proposed,
    changes: pass.counts.changes,
    summary: pass.summary,
    error: pass.error,
  });
  return { ...pass, id: Number(info.lastInsertRowid) };
};

export const latestPass = (db: Db): PassRecord | undefined => {
  const row = db.prepare(
    `SELECT id, started_at, finished_at, status, signals, enriched, proposed, changes, summary, error
     FROM pass ORDER BY id DESC LIMIT 1`,
  ).get() as PassRow | undefined;
  return row ? toRecord(row) : undefined;
};
