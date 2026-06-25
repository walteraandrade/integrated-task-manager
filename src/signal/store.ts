import type { Db } from "../db/index.ts";
import type { OverlayIssue } from "../overlay/store.ts";
import { resolve, type ResolveResult, type Signal, type SignalState } from "./resolver.ts";
import { listOverlayIssues } from "../overlay/store.ts";

export type TriageItem = {
  readonly signalId: string;
  readonly strongKey: string;
  readonly isTriageDebt: boolean;
  readonly state: SignalState;
  readonly owner: string | null;
  readonly issues: readonly OverlayIssue[];
};

type SignalRow = {
  readonly strong_key: string;
  readonly is_triage_debt: number;
  readonly state: string | null;
  readonly owner: string | null;
};

// strong_key is the single Signal identity (PK). The resolver path must NEVER
// write `state`: new rows default NULL; an existing Signal's state (e.g. a
// Confirmed Verdict from S04/S05) survives re-resolution untouched. All state
// writes go through setSignalState only.
// Deferred: prune drops verdict history on disappearance (S07); same-batch
// Signal ordering is not yet stabilised (S08).
const UPSERT_SIGNAL_SQL = `
  INSERT INTO signal (strong_key, is_triage_debt)
  VALUES (@strong_key, @is_triage_debt)
  ON CONFLICT (strong_key) DO UPDATE SET
    is_triage_debt = excluded.is_triage_debt,
    updated_at     = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
`;

const LINK_ISSUE_SQL =
  `UPDATE overlay_issue SET signal_id = @signal_id WHERE linear_issue_id = @linear_issue_id;`;

const persistSignal = (db: Db, signal: Signal): void => {
  db.prepare(UPSERT_SIGNAL_SQL).run({
    strong_key: signal.strongKey,
    is_triage_debt: signal.isTriageDebt ? 1 : 0,
  });
  const link = db.prepare(LINK_ISSUE_SQL);
  for (const issue of signal.issues) {
    link.run({ signal_id: signal.strongKey, linear_issue_id: issue.linearIssueId });
  }
};

const pruneOrphanSignals = (db: Db): void => {
  db.exec(`
    DELETE FROM signal
    WHERE strong_key NOT IN (SELECT signal_id FROM overlay_issue WHERE signal_id IS NOT NULL);
  `);
};

// Fold absorbed keys into their survivor on EVERY Pass — the durable record of a
// confirmed merge (signal_alias). resolve() regroups by each issue's intrinsic
// strong_key (ignoring signal_id), so a fresh persist re-points absorbed issues
// back to their own key and re-upserts the absorbed Signal. This step undoes that:
// every issue linked to an absorbed key is re-pointed to the survivor. The now-
// empty absorbed Signal is dropped by pruneOrphanSignals afterwards. The survivor
// row is guaranteed to exist because at least the absorbed issues now point to it.
// Aliases are followed transitively (a→b, b→c collapses to c) so a chain of merges
// stays consistent.
const resolveSurvivor = (
  alias: ReadonlyMap<string, string>,
  key: string,
): string => {
  let current = key;
  const seen = new Set<string>([current]);
  while (alias.has(current)) {
    const next = alias.get(current)!;
    if (seen.has(next)) break;
    seen.add(next);
    current = next;
  }
  return current;
};

const canonicalizeAliases = (db: Db): void => {
  const rows = db.prepare(
    `SELECT absorbed_key, survivor_key FROM signal_alias`,
  ).all() as { absorbed_key: string; survivor_key: string }[];
  if (rows.length === 0) return;
  const alias = new Map(rows.map((r) => [r.absorbed_key, r.survivor_key]));
  const ensure = db.prepare(
    `INSERT INTO signal (strong_key, is_triage_debt) VALUES (@survivor, 0)
     ON CONFLICT (strong_key) DO NOTHING`,
  );
  const relink = db.prepare(
    `UPDATE overlay_issue SET signal_id = @survivor WHERE signal_id = @absorbed`,
  );
  for (const absorbed of alias.keys()) {
    const survivor = resolveSurvivor(alias, absorbed);
    if (survivor === absorbed) continue;
    ensure.run({ survivor });
    relink.run({ survivor, absorbed });
  }
};

export const persistResolution = (db: Db, result: ResolveResult): void => {
  for (const signal of result.signals) {
    persistSignal(db, signal);
  }
  canonicalizeAliases(db);
  pruneOrphanSignals(db);
};

export const setSignalState = (db: Db, signalId: string, state: SignalState): void => {
  db.prepare(
    `UPDATE signal SET state = @state, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE strong_key = @strong_key;`,
  ).run({ strong_key: signalId, state });
};

export const resolveAndPersist = (db: Db): ResolveResult => {
  const result = resolve(listOverlayIssues(db));
  persistResolution(db, result);
  return result;
};

export const listTriageItems = (db: Db): readonly TriageItem[] => {
  const signals = db.prepare(
    `SELECT strong_key, is_triage_debt, state, owner FROM signal ORDER BY created_at DESC, strong_key`,
  ).all() as SignalRow[];
  const issues = listOverlayIssues(db);
  const bySignal = new Map<string, OverlayIssue[]>();
  for (const issue of issues) {
    if (issue.signalId === null) continue;
    const bucket = bySignal.get(issue.signalId);
    if (bucket) bucket.push(issue);
    else bySignal.set(issue.signalId, [issue]);
  }
  return signals.map((row) => ({
    signalId: row.strong_key,
    strongKey: row.strong_key,
    isTriageDebt: row.is_triage_debt === 1,
    state: row.state,
    owner: row.owner,
    issues: bySignal.get(row.strong_key) ?? [],
  }));
};
