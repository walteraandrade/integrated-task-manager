import type { Db } from "../index.ts";

export const id = "0007_pass";

// One row per Pass — a single run of the engine (ingest → resolve → enrich →
// propose → change-detection). status gates the watermark: only a 'success'
// Pass advances meta.last_pass, so a 'failed' Pass is retried on next launch.
// counts/summary are an at-a-glance audit trail the Digest surfaces (S08).
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE pass (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at   TEXT NOT NULL,
      finished_at  TEXT,
      status       TEXT NOT NULL CHECK (status IN ('success', 'failed')),
      signals      INTEGER NOT NULL DEFAULT 0,
      enriched     INTEGER NOT NULL DEFAULT 0,
      proposed     INTEGER NOT NULL DEFAULT 0,
      changes      INTEGER NOT NULL DEFAULT 0,
      summary      TEXT,
      error        TEXT
    );
  `);

  db.exec(`CREATE INDEX idx_pass_started ON pass (started_at);`);
};
