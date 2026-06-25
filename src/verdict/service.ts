import type { Db } from "../db/index.ts";
import { getEnrichment } from "../enrichment/store.ts";
import { listTriageItems } from "../signal/store.ts";
import { propose, snapshotOf } from "./engine.ts";
import type { Verdict } from "./engine.ts";
import {
  confirmVerdict,
  getVerdictHistory,
  overrideVerdict,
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

// Lead-only manual override → a human-authored re-triage. Captures the current
// enrichment snapshot (like proposeVerdict) so the history row carries the
// regression baseline; falls back to an empty snapshot when not yet enriched.
// Returns undefined when the Signal is unknown. Rejects "duplicate" (and any
// non-taxonomy verdict) by throwing — the route maps that to a 400.
export const overrideOne = (
  db: Db,
  signalKey: string,
  verdict: Verdict,
  rationale?: string,
): VerdictState | undefined => {
  const item = listTriageItems(db).find((i) => i.signalId === signalKey);
  if (!item) return undefined;
  const enrichment = getEnrichment(db, signalKey);
  const snapshot = enrichment ? snapshotOf(enrichment) : undefined;
  return overrideVerdict(db, signalKey, verdict, rationale, snapshot);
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
