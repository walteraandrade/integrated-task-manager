import type { Db } from "../index.ts";

export const id = "0005_verdict";

// A Verdict lives on the Signal (strong_key) and propagates to its Linear
// Issues (S05 iterates them on write-back). `verdict` is the current verdict;
// `status` gates side effects: 'proposed' has none, 'confirmed' is the human
// gate that S05 will act on. `verdict_history` keeps every transition as
// context — S07 regression reads prior dispatched verdicts off it, comparing
// the dispatch-time metric snapshot (events_at/last_seen_at/fingerprint_at)
// against current enrichment to tell "active again after going quiet" apart
// from "never stopped" (avoids false regressions).
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE verdict (
      signal_id    TEXT PRIMARY KEY REFERENCES signal (strong_key) ON DELETE CASCADE,
      verdict      TEXT NOT NULL,
      status       TEXT NOT NULL CHECK (status IN ('proposed', 'confirmed')),
      rationale    TEXT,
      proposed_at  TEXT NOT NULL,
      confirmed_at TEXT
    );
  `);

  db.exec(`
    CREATE TABLE verdict_history (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      signal_id       TEXT NOT NULL REFERENCES signal (strong_key) ON DELETE CASCADE,
      verdict         TEXT NOT NULL,
      status          TEXT NOT NULL CHECK (status IN ('proposed', 'confirmed')),
      rationale       TEXT,
      events_at       INTEGER,
      last_seen_at    TEXT,
      fingerprint_at  TEXT,
      at              TEXT NOT NULL
    );
  `);

  db.exec(`CREATE INDEX idx_verdict_history_signal ON verdict_history (signal_id, at);`);
};
