import type { Db } from "../db/index.ts";
import { listEnrichments } from "../enrichment/store.ts";
import { listTriageItems } from "./store.ts";
import { suggestMerges, type WeakMatchInput } from "./weak-match.ts";

export type MergeSuggestionStatus = "pending" | "confirmed" | "dismissed";

export type StoredMergeSuggestion = {
  readonly id: number;
  readonly signalKeys: readonly [string, string];
  readonly score: number;
  readonly reasons: readonly string[];
  readonly status: MergeSuggestionStatus;
  readonly createdAt: string;
  readonly decidedAt: string | null;
};

type SuggestionRow = {
  readonly id: number;
  readonly key_a: string;
  readonly key_b: string;
  readonly score: number;
  readonly reasons: string;
  readonly status: MergeSuggestionStatus;
  readonly created_at: string;
  readonly decided_at: string | null;
};

const now = (): string => new Date().toISOString();

const toStored = (row: SuggestionRow): StoredMergeSuggestion => ({
  id: row.id,
  signalKeys: [row.key_a, row.key_b],
  score: row.score,
  reasons: JSON.parse(row.reasons) as string[],
  status: row.status,
  createdAt: row.created_at,
  decidedAt: row.decided_at,
});

// Recompute weak-match suggestions from current Signals + enrichment and persist
// the PENDING ones. Idempotent per pair: an already-existing row (pending OR
// decided) is left untouched — re-suggesting a dismissed/confirmed pair would
// resurface a call the human already made. Only brand-new pairs are inserted as
// pending. NO merge happens here; this is the suggestion side only.
export const recomputeMergeSuggestions = (db: Db): readonly StoredMergeSuggestion[] => {
  const enrichments = listEnrichments(db);
  const inputs: WeakMatchInput[] = listTriageItems(db).map((item) => ({
    signal: {
      strongKey: item.strongKey,
      isTriageDebt: item.isTriageDebt,
      state: item.state,
      issues: item.issues,
    },
    enrichment: enrichments.get(item.signalId) ?? null,
  }));

  const suggestions = suggestMerges(inputs);
  const insert = db.prepare(
    `INSERT INTO merge_suggestion (key_a, key_b, score, reasons, status)
     VALUES (@key_a, @key_b, @score, @reasons, 'pending')
     ON CONFLICT (key_a, key_b) DO NOTHING`,
  );
  for (const s of suggestions) {
    insert.run({
      key_a: s.signalKeys[0],
      key_b: s.signalKeys[1],
      score: s.score,
      reasons: JSON.stringify(s.reasons),
    });
  }
  return listMergeSuggestions(db, "pending");
};

export const listMergeSuggestions = (
  db: Db,
  status?: MergeSuggestionStatus,
): readonly StoredMergeSuggestion[] => {
  const rows = status
    ? db.prepare(
      `SELECT * FROM merge_suggestion WHERE status = ? ORDER BY score DESC, id`,
    ).all(status) as SuggestionRow[]
    : db.prepare(`SELECT * FROM merge_suggestion ORDER BY score DESC, id`)
      .all() as SuggestionRow[];
  return rows.map(toStored);
};

export const getMergeSuggestion = (
  db: Db,
  id: number,
): StoredMergeSuggestion | undefined => {
  const row = db.prepare(`SELECT * FROM merge_suggestion WHERE id = ?`)
    .get(id) as SuggestionRow | undefined;
  return row ? toStored(row) : undefined;
};

export type MergeOutcome = {
  readonly suggestion: StoredMergeSuggestion;
  readonly survivor: string;
  readonly absorbed: string;
  readonly movedIssues: number;
  // True when the suggestion was already decided — nothing was collapsed this call.
  readonly alreadyDecided: boolean;
  // True when the absorbed side's confirmed verdict was carried over because the
  // survivor had none (ADR 0002: never discard a human decision).
  readonly verdictCarriedOver: boolean;
};

// Carry the absorbed Signal's verdict/history/writeback onto the survivor instead
// of cascade-deleting them (ADR 0002: a confirmed decision + its write-back
// idempotency marker must never be silently lost). Reconciliation:
//   - history + writeback rows are RE-POINTED to the survivor (writeback PK is
//     (signal_id, linear_issue_id) — re-point only rows whose pair is free on the
//     survivor; a genuine duplicate marker is dropped, never re-posted);
//   - if the survivor has NO verdict and the absorbed has one, the absorbed verdict
//     row is re-pointed to the survivor (carry-over);
//   - if both have a verdict, the survivor's standing verdict wins (its row stays);
//     the absorbed verdict row is dropped but its history is retained (re-pointed
//     above) as context.
const reconcileAbsorbedSide = (
  db: Db,
  survivor: string,
  absorbed: string,
): boolean => {
  // Re-point history unconditionally — it is append-only context, never lost.
  db.prepare(
    `UPDATE verdict_history SET signal_id = @survivor WHERE signal_id = @absorbed`,
  ).run({ survivor, absorbed });

  // Re-point write-back markers whose (survivor, linear_issue_id) is still free, so
  // no UNIQUE clash; an already-present marker on the survivor means that issue was
  // already written for the survivor verdict → drop the absorbed dup (no re-post).
  db.prepare(
    `UPDATE writeback SET signal_id = @survivor
     WHERE signal_id = @absorbed
       AND linear_issue_id NOT IN (
         SELECT linear_issue_id FROM writeback WHERE signal_id = @survivor
       )`,
  ).run({ survivor, absorbed });
  db.prepare(`DELETE FROM writeback WHERE signal_id = @absorbed`).run({ absorbed });

  const survivorVerdict = db.prepare(
    `SELECT 1 FROM verdict WHERE signal_id = ?`,
  ).get(survivor);
  const absorbedVerdict = db.prepare(
    `SELECT 1 FROM verdict WHERE signal_id = ?`,
  ).get(absorbed);

  let carriedOver = false;
  if (!survivorVerdict && absorbedVerdict) {
    db.prepare(
      `UPDATE verdict SET signal_id = @survivor WHERE signal_id = @absorbed`,
    ).run({ survivor, absorbed });
    carriedOver = true;
  } else if (absorbedVerdict) {
    // Survivor's verdict stands; drop the absorbed verdict row (history kept above).
    db.prepare(`DELETE FROM verdict WHERE signal_id = @absorbed`).run({ absorbed });
  }
  return carriedOver;
};

// Confirm a suggestion → COLLAPSE the two Signals into one Triage Item, DURABLY.
// HITL: the only path that merges, and only on an explicit human confirm.
// Mechanism (atomic, single transaction):
//   1. record signal_alias(absorbed → survivor) — the durable record the resolver
//      honours on every Pass (so the merge is NOT undone on the next ingest);
//   2. carry the absorbed side's verdict/history/writeback onto the survivor
//      (reconcileAbsorbedSide) — nothing a human decided is lost;
//   3. re-point the absorbed overlay issues to the survivor;
//   4. delete the now-empty absorbed Signal row directly (its dependent rows were
//      re-pointed in step 2 — we do NOT rely on CASCADE, which would discard them);
//   5. mark the suggestion confirmed.
// The survivor's verdict/state then propagates to ALL underlying Linear Issues
// (one decision, all issues). Idempotent: a non-pending suggestion returns
// alreadyDecided=true with the recorded survivor/absorbed (no empty sentinels).
//
// Survivor choice: keep the Signal with a real strong match (sentry: key) over a
// triage-debt (linear: key) one, so identity stays anchored to the Sentry issue;
// tie-break on the lexically smaller key for determinism.
export const confirmMergeSuggestion = (
  db: Db,
  id: number,
): MergeOutcome | undefined => {
  const suggestion = getMergeSuggestion(db, id);
  if (!suggestion) return undefined;

  const [a, b] = suggestion.signalKeys;
  const aDebt = a.startsWith("linear:");
  const bDebt = b.startsWith("linear:");
  const survivor = aDebt === bDebt ? (a < b ? a : b) : aDebt ? b : a;
  const absorbed = survivor === a ? b : a;

  if (suggestion.status !== "pending") {
    return {
      suggestion,
      survivor,
      absorbed,
      movedIssues: 0,
      alreadyDecided: true,
      verdictCarriedOver: false,
    };
  }

  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO signal_alias (absorbed_key, survivor_key) VALUES (@absorbed, @survivor)
       ON CONFLICT (absorbed_key) DO UPDATE SET survivor_key = excluded.survivor_key`,
    ).run({ absorbed, survivor });

    const verdictCarriedOver = reconcileAbsorbedSide(db, survivor, absorbed);

    const moved = db.prepare(
      `UPDATE overlay_issue SET signal_id = @survivor WHERE signal_id = @absorbed`,
    ).run({ survivor, absorbed });

    db.prepare(`DELETE FROM signal WHERE strong_key = @absorbed`).run({ absorbed });
    db.prepare(
      `UPDATE merge_suggestion SET status = 'confirmed', decided_at = @at WHERE id = @id`,
    ).run({ id, at: now() });
    db.exec("COMMIT");
    return {
      suggestion: getMergeSuggestion(db, id)!,
      survivor,
      absorbed,
      movedIssues: Number(moved.changes),
      alreadyDecided: false,
      verdictCarriedOver,
    };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
};

// Dismiss a suggestion → keep the two Signals separate (the err-toward-not-merging
// default outcome). Idempotent: a non-pending suggestion is returned unchanged.
export const dismissMergeSuggestion = (
  db: Db,
  id: number,
): StoredMergeSuggestion | undefined => {
  const suggestion = getMergeSuggestion(db, id);
  if (!suggestion) return undefined;
  if (suggestion.status !== "pending") return suggestion;
  db.prepare(
    `UPDATE merge_suggestion SET status = 'dismissed', decided_at = @at WHERE id = @id`,
  ).run({ id, at: now() });
  return getMergeSuggestion(db, id);
};
