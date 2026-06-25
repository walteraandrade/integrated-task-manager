import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { runIngest } from "../overlay/ingest.ts";
import { diffSince, type OverlayChange } from "../overlay/changes.ts";
import { listTriageItems } from "../signal/store.ts";
import { recomputeMergeSuggestions } from "../signal/merge-store.ts";
import { enrichSignal } from "../enrichment/service.ts";
import { proposeVerdict } from "../verdict/service.ts";
import { getEnrichment } from "../enrichment/store.ts";
import { metricsOf } from "../verdict/engine.ts";
import { getVerdict, reopenAsRegression } from "../verdict/store.ts";
import { advanceLastPass, readLastPass } from "./watermark.ts";
import { type PassRecord, recordPass } from "./store.ts";

export type PassResult = {
  readonly pass: PassRecord;
  readonly changes: readonly OverlayChange[];
};

// The Pass step functions, injectable so a test can substitute a failing step
// and assert the watermark does NOT advance. Defaults reuse the real modules —
// the Pass NEVER reimplements ingest/enrich/propose, and NEVER writes back to
// Linear (write-back stays a human confirm action; no write-back call here).
export type PassDeps = {
  readonly ingest: (db: Db, config: Config) => Promise<unknown>;
  readonly enrich: (db: Db, config: Config, signalKey: string) => Promise<unknown>;
  readonly propose: (db: Db, signalKey: string) => unknown;
  // Detect a Regression on a standing CONFIRMED dispatched verdict and reopen it
  // to 'proposed' (no write-back). Returns whether it reopened, so the Pass can
  // skip re-proposing a just-reopened item (no duplicate history). Pure decision
  // logic lives in the Verdict Engine; this only wires persistence.
  readonly detectRegression: (db: Db, signalKey: string) => boolean;
};

const reopenIfRegressed = (db: Db, signalKey: string): boolean => {
  const standing = getVerdict(db, signalKey);
  if (!standing || standing.status !== "confirmed") return false;
  const enrichment = getEnrichment(db, signalKey);
  if (!enrichment) return false;
  const before = standing.isRegression;
  const after = reopenAsRegression(db, signalKey, metricsOf(enrichment));
  return !!after && after.isRegression && !before;
};

export const defaultPassDeps: PassDeps = {
  ingest: (db, config) => runIngest(db, selectLinearPort(config)),
  enrich: (db, config, signalKey) => enrichSignal(db, config, signalKey),
  propose: (db, signalKey) => proposeVerdict(db, signalKey),
  detectRegression: (db, signalKey) => reopenIfRegressed(db, signalKey),
};

// One Pass: ingest → resolve (inside ingest) → enrich → propose → change-detect.
// `since` is captured BEFORE the watermark advances so diffSince reports what
// moved relative to the previous successful Pass. On failure the Pass is still
// recorded (status 'failed') but the watermark is left stale → retried next launch.
export const runPass = async (
  db: Db,
  config: Config,
  deps: PassDeps = defaultPassDeps,
): Promise<PassResult> => {
  const startedAt = new Date().toISOString();
  const since = readLastPass(db) ?? "";

  try {
    await deps.ingest(db, config);

    const items = listTriageItems(db);
    let enriched = 0;
    let proposed = 0;
    for (const item of items) {
      const summary = await deps.enrich(db, config, item.signalId);
      if (summary) enriched++;
      // A standing CONFIRMED verdict is the human's decision: the Pass never
      // re-proposes over it. It is only reopened by regression detection — a
      // recurrence after going quiet — which leaves it 'proposed' for re-confirm.
      const standing = getVerdict(db, item.signalId);
      if (standing && standing.status === "confirmed") {
        deps.detectRegression(db, item.signalId);
        continue;
      }
      // A reopened regression is 'proposed' awaiting re-confirm: do NOT re-propose
      // over it, or its verdict label + regression rationale (the human's context)
      // get overwritten before they can act. Mirrors the confirmed-skip above.
      if (standing && standing.isRegression) continue;
      const verdict = deps.propose(db, item.signalId);
      if (verdict) proposed++;
    }

    // Weak-match pass: recompute SUGGESTIONS (never auto-merge) now that titles +
    // culprit are enriched. Runs after resolve()'s structural grouping, which it
    // leaves untouched — a human confirms before any collapse (ADR 0002).
    recomputeMergeSuggestions(db);

    const changes = diffSince(db, since);
    const finishedAt = new Date().toISOString();

    const pass = recordPass(db, {
      startedAt,
      finishedAt,
      status: "success",
      counts: { signals: items.length, enriched, proposed, changes: changes.length },
      summary: JSON.stringify({
        signals: items.length,
        enriched,
        proposed,
        changes: changes.length,
      }),
      error: null,
    });

    advanceLastPass(db, finishedAt);

    return { pass, changes };
  } catch (err) {
    const pass = recordPass(db, {
      startedAt,
      finishedAt: new Date().toISOString(),
      status: "failed",
      counts: { signals: 0, enriched: 0, proposed: 0, changes: 0 },
      summary: null,
      error: err instanceof Error ? err.message : String(err),
    });
    return { pass, changes: [] };
  }
};
