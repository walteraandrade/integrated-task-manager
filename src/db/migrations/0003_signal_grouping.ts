import type { Db } from "../index.ts";

export const id = "0003_signal_grouping";

export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE signal (
      strong_key     TEXT PRIMARY KEY,
      is_triage_debt INTEGER NOT NULL DEFAULT 0,
      state          TEXT,
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  db.exec(
    `ALTER TABLE overlay_issue ADD COLUMN signal_id TEXT REFERENCES signal (strong_key);`,
  );

  db.exec(`CREATE INDEX idx_overlay_issue_signal ON overlay_issue (signal_id);`);
};
