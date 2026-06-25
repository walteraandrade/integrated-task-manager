import type { Db } from "../db/index.ts";
import { getEnrichment } from "../enrichment/store.ts";
import { listTriageItems } from "../signal/store.ts";
import { propose, snapshotOf } from "./engine.ts";
import {
  confirmVerdict,
  getVerdictHistory,
  recordProposed,
  type VerdictState,
} from "./store.ts";

// Computes + records a Proposed Verdict. Side-effect-free w.r.t. Linear: only
// the local Overlay is touched. Safe to run unattended (S06 Pass calls this).
export const proposeVerdict = (db: Db, signalKey: string): VerdictState | undefined => {
  const item = listTriageItems(db).find((i) => i.signalId === signalKey);
  if (!item) return undefined;
  const enrichment = getEnrichment(db, signalKey);
  if (!enrichment) return undefined;
  const history = getVerdictHistory(db, signalKey);
  const proposed = propose(enrichment, history);
  return recordProposed(db, signalKey, proposed, snapshotOf(enrichment));
};

export type BatchConfirmResult = {
  readonly confirmed: readonly string[];
  readonly notFound: readonly string[];
};

export const confirmOne = (db: Db, signalKey: string): VerdictState | undefined =>
  confirmVerdict(db, signalKey);

export const confirmBatch = (
  db: Db,
  signalKeys: readonly string[],
): BatchConfirmResult => {
  const confirmed: string[] = [];
  const notFound: string[] = [];
  for (const key of signalKeys) {
    const result = confirmVerdict(db, key);
    if (result) confirmed.push(key);
    else notFound.push(key);
  }
  return { confirmed, notFound };
};
