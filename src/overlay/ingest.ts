import type { Db } from "../db/index.ts";
import type { LinearPort } from "../linear/port.ts";
import { countOverlayIssues, upsertOverlayIssue } from "./store.ts";

export type IngestSummary = {
  readonly fetched: number;
  readonly ingested: number;
  readonly updated: number;
  readonly withSentryLink: number;
};

export const runIngest = async (db: Db, port: LinearPort): Promise<IngestSummary> => {
  const issues = await port.ingest();
  const before = countOverlayIssues(db);
  for (const issue of issues) {
    upsertOverlayIssue(db, issue);
  }
  const after = countOverlayIssues(db);
  const ingested = after - before;
  return {
    fetched: issues.length,
    ingested,
    updated: issues.length - ingested,
    withSentryLink: issues.filter((i) => i.sentryLink !== undefined).length,
  };
};
