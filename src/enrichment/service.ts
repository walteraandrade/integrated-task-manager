import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { listTriageItems } from "../signal/store.ts";
import { selectSentryPort } from "../sentry/index.ts";
import { selectPostHogPort } from "../posthog/index.ts";
import { selectRootCauseAnalyzer } from "../agent/index.ts";
import { enrich, type EnrichmentPorts } from "./enrich.ts";
import { getEnrichment, saveEnrichment } from "./store.ts";
import type { EnrichmentSummary } from "./summary.ts";

export const selectEnrichmentPorts = (config: Config): EnrichmentPorts => ({
  sentry: selectSentryPort(config),
  posthog: selectPostHogPort(config),
  analyzer: selectRootCauseAnalyzer(config),
});

// S16: report whether the enrichment was re-run or skipped (snapshot unchanged
// since last enrichment) so a Pass can count enriched-vs-skipped. `skipped:true`
// means no `claude -p` analyze call was made; the stored summary is untouched.
export type EnrichOutcome = {
  readonly summary: EnrichmentSummary;
  readonly skipped: boolean;
};

export const enrichSignalDetailed = async (
  db: Db,
  config: Config,
  signalKey: string,
  signal?: AbortSignal,
): Promise<EnrichOutcome | undefined> => {
  const item = listTriageItems(db).find((i) => i.signalId === signalKey);
  if (!item) return undefined;
  const prior = getEnrichment(db, signalKey);
  const summary = await enrich(item, selectEnrichmentPorts(config), prior, signal);
  if (prior && summary === prior) return { summary, skipped: true };
  saveEnrichment(db, summary);
  return { summary, skipped: false };
};

export const enrichSignal = async (
  db: Db,
  config: Config,
  signalKey: string,
): Promise<EnrichmentSummary | undefined> =>
  (await enrichSignalDetailed(db, config, signalKey))?.summary;
