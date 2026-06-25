import type { Db } from "../index.ts";

export const id = "0009_merge_suggestion";

// S09: weak-match merge SUGGESTIONS — never an auto-merge (ADR 0002). A row is a
// proposed collapse of two Signals; `status` is the human gate: 'pending' awaits a
// decision, 'confirmed' was merged, 'dismissed' kept them separate. The pair is
// stored canonically (key_a < key_b) so (a,b)==(b,a) and a UNIQUE constraint stops
// the same pair being suggested twice. reasons is a JSON array of why it fired.
// No FK to signal: a Signal can be pruned/re-keyed across Passes; we recompute
// suggestions each Pass and keep decided rows as a record of the human's call.
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE merge_suggestion (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      key_a      TEXT NOT NULL,
      key_b      TEXT NOT NULL,
      score      REAL NOT NULL,
      reasons    TEXT NOT NULL,
      status     TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'confirmed', 'dismissed')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      decided_at TEXT,
      CHECK (key_a < key_b),
      UNIQUE (key_a, key_b)
    );
  `);

  db.exec(`CREATE INDEX idx_merge_suggestion_status ON merge_suggestion (status);`);
};
