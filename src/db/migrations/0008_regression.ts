import type { Db } from "../index.ts";

export const id = "0008_regression";

// S07: the Overlay is stateful, so it can detect a Regression — a confirmed
// dispatched verdict (false-positive/wontfix/stale) that recurs. On detection
// the verdict auto-reopens to 'proposed' carrying `is_regression`; the prior
// decision stays in verdict_history as context. `changed` marks a re-proposed
// verdict whose underlying metrics moved since the last Pass. Both are read-only
// flags on the current verdict row — write-back stays gated on a human confirm.
export const up = (db: Db): void => {
  db.exec(`ALTER TABLE verdict ADD COLUMN is_regression INTEGER NOT NULL DEFAULT 0;`);
  db.exec(`ALTER TABLE verdict ADD COLUMN changed INTEGER NOT NULL DEFAULT 0;`);
};
