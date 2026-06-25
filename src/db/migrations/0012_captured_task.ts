import type { Db } from "../index.ts";

export const id = "0012_captured_task";

// A Captured Task is a Work Item in the REQUEST stream: a Linear Issue born from a
// manually-captured external request. It is tracked, NOT triaged — so it lives in
// its own table, deliberately apart from `signal` / `verdict` / `enrichment`. It
// carries NO Signal and NO Verdict by construction: nothing here references those
// tables, and the capture path never calls the Signal Resolver or Verdict Engine.
// The Overlay we keep is staleness only: `created_at` (registered N days ago) and
// `last_touched_at` drive the "untouched" attention surfaced in the Digest
// going-stale block. A trivial task is created and closed at once (status
// 'closed'); a larger one graduates into several Linear Issues, one row each
// sharing a `capture_id` so the breakdown stays grouped.
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE captured_task (
      id              TEXT PRIMARY KEY,
      capture_id      TEXT NOT NULL,
      linear_issue_id TEXT NOT NULL,
      identifier      TEXT,
      title           TEXT NOT NULL,
      body            TEXT,
      status          TEXT NOT NULL CHECK (status IN ('open', 'closed')),
      request_text    TEXT NOT NULL,
      drafted_by      TEXT NOT NULL CHECK (drafted_by IN ('claude', 'stub')),
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_touched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      closed_at       TEXT
    );
  `);

  db.exec(`CREATE INDEX idx_captured_task_capture ON captured_task (capture_id);`);
  db.exec(`CREATE INDEX idx_captured_task_status ON captured_task (status, created_at);`);
};
