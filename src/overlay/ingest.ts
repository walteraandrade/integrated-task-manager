import type { Db } from "../db/index.ts";
import type { LinearPort } from "../linear/port.ts";
import { countOverlayIssues, upsertOverlayIssue } from "./store.ts";
import { resolveAndPersist } from "../signal/store.ts";

export type IngestSummary = {
  readonly fetched: number;
  readonly ingested: number;
  readonly updated: number;
  readonly withSentryLink: number;
  readonly signals: number;
  readonly triageDebt: number;
};

export const runIngest = async (db: Db, port: LinearPort): Promise<IngestSummary> => {
  const issues = await port.ingest();
  const before = countOverlayIssues(db);
  for (const issue of issues) {
    upsertOverlayIssue(db, issue);
  }
  const after = countOverlayIssues(db);
  const ingested = after - before;
  const { signals } = resolveAndPersist(db);
  return {
    fetched: issues.length,
    ingested,
    updated: issues.length - ingested,
    withSentryLink: issues.filter((i) => i.sentryLink !== undefined).length,
    signals: signals.length,
    triageDebt: signals.filter((s) => s.isTriageDebt).length,
  };
};
