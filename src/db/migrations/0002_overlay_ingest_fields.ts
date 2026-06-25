import type { Db } from "../index.ts";

export const id = "0002_overlay_ingest_fields";

export const up = (db: Db): void => {
  db.exec(`ALTER TABLE overlay_issue ADD COLUMN identifier TEXT;`);
  db.exec(`ALTER TABLE overlay_issue ADD COLUMN status TEXT;`);
  db.exec(`ALTER TABLE overlay_issue ADD COLUMN sentry_issue_id TEXT;`);
  db.exec(`ALTER TABLE overlay_issue ADD COLUMN linear_created_at TEXT;`);
  db.exec(`ALTER TABLE overlay_issue ADD COLUMN linear_updated_at TEXT;`);
  db.exec(
    `ALTER TABLE overlay_issue ADD COLUMN seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));`,
  );

  db.exec(
    `CREATE INDEX idx_overlay_issue_sentry ON overlay_issue (sentry_issue_id);`,
  );
};
