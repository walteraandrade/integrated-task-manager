import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { setOwner, type OwnerOutcome } from "./store.ts";
import { writeBackSignal } from "../writeback/writeback.ts";
import type { WriteBackReceipt } from "../writeback/writeback.ts";

export type AssignOwnerResult = OwnerOutcome & {
  readonly writeBack?: WriteBackReceipt | undefined;
};

// Lead-only entry point for setting/changing/clearing an Owner. Guarded to
// actionable items by setOwner. On success it re-runs write-back so an Owner
// change propagates to the Linear assignee — but ONLY for an already-confirmed
// actionable item (writeBackSignal short-circuits otherwise). It never proposes,
// confirms, or recomputes a verdict, so changing the Owner is not a re-triage.
export const assignOwner = async (
  db: Db,
  config: Config,
  signalKey: string,
  owner: string | null,
): Promise<AssignOwnerResult> => {
  const outcome = setOwner(db, signalKey, owner);
  if (!outcome.ok) return outcome;
  const writeBack = await writeBackSignal(db, selectLinearPort(config), signalKey);
  return { ...outcome, writeBack };
};
