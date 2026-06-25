import type { Db } from "../index.ts";

export const id = "0011_owner";

// Owner lives on the Signal (strong_key), a SEPARATE axis from the Verdict.
// It is meaningful only when the Verdict is 'actionable' and is set ONLY by the
// lead (never by a Pass / enrichment / verdict engine). On write-back it maps to
// the Linear `assignee` and is folded into the per-issue content_hash so an Owner
// change re-triggers a write-back. NULL means unassigned; changing it is NOT a
// re-triage and leaves the verdict row untouched.
export const up = (db: Db): void => {
  db.exec(`ALTER TABLE signal ADD COLUMN owner TEXT;`);
};
