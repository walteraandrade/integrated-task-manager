import type { Db } from "../db/index.ts";
import type { EnrichmentSummary } from "./summary.ts";

type EnrichmentRow = {
  readonly signal_id: string;
  readonly summary: string;
};

const UPSERT_SQL = `
  INSERT INTO enrichment (signal_id, summary, enriched_at)
  VALUES (@signal_id, @summary, @enriched_at)
  ON CONFLICT (signal_id) DO UPDATE SET
    summary     = excluded.summary,
    enriched_at = excluded.enriched_at;
`;

export const saveEnrichment = (db: Db, summary: EnrichmentSummary): void => {
  db.prepare(UPSERT_SQL).run({
    signal_id: summary.signalId,
    summary: JSON.stringify(summary),
    enriched_at: summary.enrichedAt,
  });
};

export const getEnrichment = (db: Db, signalId: string): EnrichmentSummary | undefined => {
  const row = db.prepare(
    "SELECT signal_id, summary FROM enrichment WHERE signal_id = ?",
  ).get(signalId) as EnrichmentRow | undefined;
  return row ? (JSON.parse(row.summary) as EnrichmentSummary) : undefined;
};

export const listEnrichments = (db: Db): ReadonlyMap<string, EnrichmentSummary> => {
  const rows = db.prepare("SELECT signal_id, summary FROM enrichment").all() as EnrichmentRow[];
  return new Map(rows.map((r) => [r.signal_id, JSON.parse(r.summary) as EnrichmentSummary]));
};
