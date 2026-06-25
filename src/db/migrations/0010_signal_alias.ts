import type { Db } from "../index.ts";

export const id = "0010_signal_alias";

// S09 durability: a confirmed merge must SURVIVE every Pass. resolve() regroups by
// each issue's intrinsic strong_key and ignores overlay_issue.signal_id, so simply
// re-pointing issues + deleting the absorbed Signal is undone next ingest (the
// intrinsic key regenerates the absorbed Signal). The alias is the durable record:
// absorbed_key → survivor_key. A post-resolve canonicalization step folds absorbed
// keys into the survivor on EVERY Pass. We DROP the absorbed signal row only via
// that step (it stays folded), never relying on CASCADE — which would discard the
// absorbed side's confirmed verdict / history / write-back markers (ADR 0002).
export const up = (db: Db): void => {
  db.exec(`
    CREATE TABLE signal_alias (
      absorbed_key TEXT PRIMARY KEY,
      survivor_key TEXT NOT NULL,
      created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      CHECK (absorbed_key <> survivor_key)
    );
  `);

  db.exec(`CREATE INDEX idx_signal_alias_survivor ON signal_alias (survivor_key);`);
};
