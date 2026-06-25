import type { Db } from "../db/index.ts";

export type WriteBackMarker = {
  readonly signalId: string;
  readonly linearIssueId: string;
  readonly verdict: string;
  readonly contentHash: string;
  readonly commentId: string | null;
  readonly statusWritten: string | null;
  readonly writtenBackAt: string;
};

type MarkerRow = {
  readonly signal_id: string;
  readonly linear_issue_id: string;
  readonly verdict: string;
  readonly content_hash: string;
  readonly comment_id: string | null;
  readonly status_written: string | null;
  readonly written_back_at: string;
};

const toMarker = (row: MarkerRow): WriteBackMarker => ({
  signalId: row.signal_id,
  linearIssueId: row.linear_issue_id,
  verdict: row.verdict,
  contentHash: row.content_hash,
  commentId: row.comment_id,
  statusWritten: row.status_written,
  writtenBackAt: row.written_back_at,
});

export const getMarker = (
  db: Db,
  signalId: string,
  linearIssueId: string,
): WriteBackMarker | undefined => {
  const row = db.prepare(
    `SELECT signal_id, linear_issue_id, verdict, content_hash, comment_id, status_written, written_back_at
     FROM writeback WHERE signal_id = ? AND linear_issue_id = ?`,
  ).get(signalId, linearIssueId) as MarkerRow | undefined;
  return row ? toMarker(row) : undefined;
};

export const listMarkers = (db: Db, signalId: string): readonly WriteBackMarker[] => {
  const rows = db.prepare(
    `SELECT signal_id, linear_issue_id, verdict, content_hash, comment_id, status_written, written_back_at
     FROM writeback WHERE signal_id = ?`,
  ).all(signalId) as MarkerRow[];
  return rows.map(toMarker);
};

// Upsert keyed on (signal_id, linear_issue_id): a fresh confirmation with a new
// content_hash overwrites the prior marker. The PK guarantees at most one marker
// per issue, so a re-run with a matching hash is detected before this is reached.
export const recordMarker = (db: Db, marker: WriteBackMarker): void => {
  db.prepare(
    `INSERT INTO writeback
       (signal_id, linear_issue_id, verdict, content_hash, comment_id, status_written, written_back_at)
     VALUES (@signal_id, @linear_issue_id, @verdict, @content_hash, @comment_id, @status_written, @written_back_at)
     ON CONFLICT (signal_id, linear_issue_id) DO UPDATE SET
       verdict         = excluded.verdict,
       content_hash    = excluded.content_hash,
       comment_id      = excluded.comment_id,
       status_written  = excluded.status_written,
       written_back_at = excluded.written_back_at`,
  ).run({
    signal_id: marker.signalId,
    linear_issue_id: marker.linearIssueId,
    verdict: marker.verdict,
    content_hash: marker.contentHash,
    comment_id: marker.commentId,
    status_written: marker.statusWritten,
    written_back_at: marker.writtenBackAt,
  });
};
