import type { Db } from "../index.ts";

export const id = "0006_writeback";

// The write-back marker. One row per Linear Issue that received a write-back for
// a Confirmed actionable Verdict. It is the idempotency guard: before posting
// the enrichment comment + setting status, S05 checks for an existing row keyed
// on (signal_id, linear_issue_id) whose content_hash matches the confirmation
// being written. A match means "already posted for this exact confirmed verdict"
// → skip (no double comment). content_hash binds the marker to the verdict +
// enrichment payload, so a genuinely new confirmation (re-proposed → re-confirmed
// with fresh enrichment) writes again rather than being silently suppressed.
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE writeback (
      signal_id        TEXT NOT NULL REFERENCES signal (strong_key) ON DELETE CASCADE,
      linear_issue_id  TEXT NOT NULL,
      verdict          TEXT NOT NULL,
      content_hash     TEXT NOT NULL,
      comment_id       TEXT,
      status_written   TEXT,
      written_back_at  TEXT NOT NULL,
      PRIMARY KEY (signal_id, linear_issue_id)
    );
  `);
};
