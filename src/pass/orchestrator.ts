import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { runIngest } from "../overlay/ingest.ts";
import { diffSince, type OverlayChange } from "../overlay/changes.ts";
import { listTriageItems } from "../signal/store.ts";
import { recomputeMergeSuggestions } from "../signal/merge-store.ts";
import { enrichSignalDetailed } from "../enrichment/service.ts";
import { proposeVerdict } from "../verdict/service.ts";
import { getEnrichment } from "../enrichment/store.ts";
import { metricsOf } from "../verdict/engine.ts";
import { getVerdict, reopenAsRegression } from "../verdict/store.ts";
import { advanceLastPass, readLastPass } from "./watermark.ts";
import { type PassRecord, recordPass } from "./store.ts";
import { mapWithConcurrency } from "./concurrency.ts";

export type PassResult = {
  readonly pass: PassRecord;
  readonly changes: readonly OverlayChange[];
};

// S16: the Pass can report progress and observe cancellation. Both are optional
// so a test (or the catch-up scheduler) can call runPass without the job tracker.
export type PassControls = {
  readonly signal?: AbortSignal;
  readonly progress?: (p: { enriched: number; skipped: number; total: number }) => void;
};

// One enrichment outcome the Pass counts: skipped means the snapshot did not move
// since last enrichment, so no `claude -p` analyze call was made.
export type EnrichResult = { readonly enriched: boolean; readonly skipped: boolean };

// The Pass step functions, injectable so a test can substitute a failing step
// and assert the watermark does NOT advance. Defaults reuse the real modules —
// the Pass NEVER reimplements ingest/enrich/propose, and NEVER writes back to
// Linear (write-back stays a human confirm action; no write-back call here).
export type PassDeps = {
  readonly ingest: (db: Db, config: Config) => Promise<unknown>;
  readonly enrich: (
    db: Db,
    config: Config,
    signalKey: string,
    signal?: AbortSignal,
  ) => Promise<EnrichResult>;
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
  enrich: async (db, config, signalKey, signal) => {
    const outcome = await enrichSignalDetailed(db, config, signalKey, signal);
    return { enriched: outcome !== undefined, skipped: outcome?.skipped ?? false };
  },
  propose: (db, signalKey) => proposeVerdict(db, signalKey),
  detectRegression: (db, signalKey) => reopenIfRegressed(db, signalKey),
};

// One Pass: ingest → resolve (inside ingest) → enrich → propose → change-detect.
// `since` is captured BEFORE the watermark advances so diffSince reports what
// moved relative to the previous successful Pass. On failure the Pass is still
// recorded (status 'failed') but the watermark is left stale → retried next launch.
//
// S16: enrichment runs with bounded concurrency (config.passConcurrency), skips
// Signals whose data did not move since last enrichment, reports n/total progress,
// and is cancellable (controls.signal). The verdict/propose/regression decision
// per item is unchanged — only ordering becomes concurrent (each item touches
// only its own rows, so the per-item writes stay independent).
export const runPass = async (
  db: Db,
  config: Config,
  deps: PassDeps = defaultPassDeps,
  controls: PassControls = {},
): Promise<PassResult> => {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const since = readLastPass(db) ?? "";

  try {
    await deps.ingest(db, config);

    const items = listTriageItems(db);
    const total = items.length;
    let enriched = 0;
    let skipped = 0;
    let proposed = 0;
    controls.progress?.({ enriched, skipped, total });

    const processOne = async (item: { signalId: string }): Promise<void> => {
      const result = await deps.enrich(db, config, item.signalId, controls.signal);
      if (result.skipped) skipped++;
      else if (result.enriched) enriched++;
      controls.progress?.({ enriched, skipped, total });

      // A standing CONFIRMED verdict is the human's decision: the Pass never
      // re-proposes over it. It is only reopened by regression detection — a
      // recurrence after going quiet — which leaves it 'proposed' for re-confirm.
      const standing = getVerdict(db, item.signalId);
      if (standing && standing.status === "confirmed") {
        deps.detectRegression(db, item.signalId);
        return;
      }
      // A reopened regression is 'proposed' awaiting re-confirm: do NOT re-propose
      // over it, or its verdict label + regression rationale (the human's context)
      // get overwritten before they can act. Mirrors the confirmed-skip above.
      if (standing && standing.isRegression) return;
      if (deps.propose(db, item.signalId)) proposed++;
    };

    await mapWithConcurrency(items, config.passConcurrency, processOne, controls.signal);

    if (controls.signal?.aborted) throw new Error("cancelled");

    // Weak-match pass: recompute SUGGESTIONS (never auto-merge) now that titles +
    // culprit are enriched. Runs after resolve()'s structural grouping, which it
    // leaves untouched — a human confirms before any collapse (ADR 0002).
    recomputeMergeSuggestions(db);

    const changes = diffSince(db, since);
    const finishedAt = new Date().toISOString();
    const elapsedMs = Date.now() - startMs;

    console.info(
      `pass: ${total} signals — ${enriched} enriched, ${skipped} skipped, ${proposed} proposed, ${changes.length} changes in ${elapsedMs}ms`,
    );

    const pass = recordPass(db, {
      startedAt,
      finishedAt,
      status: "success",
      counts: { signals: total, enriched, proposed, changes: changes.length },
      summary: JSON.stringify({
        signals: total,
        enriched,
        skipped,
        proposed,
        changes: changes.length,
        elapsedMs,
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
