import type { Db } from "../db/index.ts";
import type { Config } from "../config.ts";
import { listTriageItems } from "../signal/store.ts";
import { listMergeSuggestions } from "../signal/merge-store.ts";
import { listEnrichments } from "../enrichment/store.ts";
import { listVerdicts } from "../verdict/store.ts";
import { diffSince } from "../overlay/changes.ts";
import { readLastPass } from "../pass/watermark.ts";
import {
  build,
  DEFAULT_DIGEST_CONFIG,
  type Digest,
  type DigestInput,
} from "./builder.ts";
import type { OverlayChange } from "../overlay/changes.ts";

// Assembles the pure builder's inputs from current Overlay state and runs it.
// On-demand: rebuilds the Digest from the Overlay rather than caching a Pass's
// output, so the worklist reflects confirmations made since the last Pass. The
// `changes` are re-derived from the last-Pass watermark (same source the Pass
// uses), so a fresh GET shows the same "changed since last Pass" set.
export const buildDigest = (
  db: Db,
  _config: Config,
  changes?: readonly OverlayChange[],
): Digest => {
  const enrichments = listEnrichments(db);
  const verdicts = listVerdicts(db);
  const items = listTriageItems(db).map((t) => ({
    signalId: t.signalId,
    strongKey: t.strongKey,
    issues: t.issues,
    verdict: verdicts.get(t.signalId) ?? null,
    enrichment: enrichments.get(t.signalId) ?? null,
  }));

  // S09: weak-match suggestions are SUGGESTIONS only (never auto-merged); they
  // surface in the needs-decision block, each carrying its id (for confirm/dismiss)
  // and the pair + reasons. Enrichment of the absorbable side feeds ranking.
  const mergeSuggestions = listMergeSuggestions(db, "pending").map((s) => ({
    signalId: s.signalKeys[0],
    into: s.signalKeys[1],
    suggestionId: s.id,
    confidence: s.score,
    detail: `suggested merge ${s.signalKeys[0]} ↔ ${s.signalKeys[1]} — ${s.reasons.join("; ")}`,
    at: s.createdAt,
    enrichment: enrichments.get(s.signalKeys[0]) ?? enrichments.get(s.signalKeys[1]) ?? null,
  }));

  const since = readLastPass(db) ?? "";
  const input: DigestInput = {
    items,
    changes: changes ?? diffSince(db, since),
    now: new Date().toISOString(),
    config: DEFAULT_DIGEST_CONFIG,
    mergeSuggestions,
  };
  return build(input);
};
