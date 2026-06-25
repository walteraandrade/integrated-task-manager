import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { listTriageItems } from "../signal/store.ts";
import { selectSentryPort } from "../sentry/index.ts";
import { selectPostHogPort } from "../posthog/index.ts";
import { selectRootCauseAnalyzer } from "../agent/index.ts";
import { enrich, type EnrichmentPorts } from "./enrich.ts";
import { saveEnrichment } from "./store.ts";
import type { EnrichmentSummary } from "./summary.ts";

export const selectEnrichmentPorts = (config: Config): EnrichmentPorts => ({
  sentry: selectSentryPort(config),
  posthog: selectPostHogPort(config),
  analyzer: selectRootCauseAnalyzer(config),
});

export const enrichSignal = async (
  db: Db,
  config: Config,
  signalKey: string,
): Promise<EnrichmentSummary | undefined> => {
  const item = listTriageItems(db).find((i) => i.signalId === signalKey);
  if (!item) return undefined;
  const summary = await enrich(item, selectEnrichmentPorts(config));
  saveEnrichment(db, summary);
  return summary;
};
