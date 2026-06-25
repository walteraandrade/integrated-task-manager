import type { Db } from "../db/index.ts";
import { getVerdict } from "../verdict/store.ts";

// Owner is the dev responsible for an `actionable` Triage Item — a SEPARATE axis
// from the Verdict. It is assigned ONLY by the lead (this module is never called
// from a Pass / enrichment / verdict engine) and maps to the Linear `assignee`
// on write-back. Changing it is NOT a re-triage: nothing here touches the verdict
// row, its status, or signal state. NULL means unassigned.

export type OwnerOutcome =
  | { readonly ok: true; readonly signalId: string; readonly owner: string | null }
  | {
    readonly ok: false;
    readonly signalId: string;
    readonly reason: "signal_not_found" | "not_actionable";
  };

export const getOwner = (db: Db, signalId: string): string | null => {
  const row = db.prepare(`SELECT owner FROM signal WHERE strong_key = ?`).get(signalId) as
    | { owner: string | null }
    | undefined;
  return row ? row.owner : null;
};

const signalExists = (db: Db, signalId: string): boolean =>
  db.prepare(`SELECT 1 FROM signal WHERE strong_key = ?`).get(signalId) !== undefined;

// Owner is meaningful ONLY when the verdict is `actionable`. Setting an owner on a
// non-actionable item is REJECTED (the verdict axis is unaffected either way).
// Passing null clears the owner. This write touches the `owner` column only — the
// verdict row, its proposed/confirmed status, and signal state are left untouched,
// so an owner change is never a re-triage.
export const setOwner = (db: Db, signalId: string, owner: string | null): OwnerOutcome => {
  if (!signalExists(db, signalId)) {
    return { ok: false, signalId, reason: "signal_not_found" };
  }
  const verdict = getVerdict(db, signalId);
  if (!verdict || verdict.verdict !== "actionable") {
    return { ok: false, signalId, reason: "not_actionable" };
  }
  const normalized = owner && owner.trim().length > 0 ? owner.trim() : null;
  db.prepare(
    `UPDATE signal SET owner = @owner, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE strong_key = @strong_key`,
  ).run({ strong_key: signalId, owner: normalized });
  return { ok: true, signalId, owner: normalized };
};
