import type { Db } from "../index.ts";

export const id = "0001_baseline_overlay";

export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  db.exec(`INSERT INTO meta (key, value) VALUES ('last_pass', NULL);`);

  db.exec(`
    CREATE TABLE overlay_issue (
      id              TEXT PRIMARY KEY,
      linear_issue_id TEXT NOT NULL UNIQUE,
      title           TEXT,
      priority        INTEGER,
      labels          TEXT,
      sentry_link     TEXT,
      raw             TEXT,
      created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  db.exec(
    `CREATE INDEX idx_overlay_issue_linear ON overlay_issue (linear_issue_id);`,
  );
};
