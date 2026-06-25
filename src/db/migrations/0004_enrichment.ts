import type { Db } from "../index.ts";

export const id = "0004_enrichment";

// Enrichment summary persisted on the Overlay, keyed by Signal identity
// (strong_key). Reused on write-back (S05) and across Passes (S06/S07).
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE enrichment (
      signal_id    TEXT PRIMARY KEY REFERENCES signal (strong_key) ON DELETE CASCADE,
      summary      TEXT NOT NULL,
      enriched_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
};
