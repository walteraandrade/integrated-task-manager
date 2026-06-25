import type { LinearPort, RawLinearAttachment, RawLinearIssue } from "./port.ts";
import { findSentryRef } from "./sentry-link.ts";

type FixtureIssue = Omit<RawLinearIssue, "sentryLink" | "sentryIssueId" | "attachments"> & {
  readonly attachments: readonly RawLinearAttachment[];
};

const fixtureUrl = new URL("./fixtures/error-stream.json", import.meta.url);

const enrich = (issue: FixtureIssue): RawLinearIssue => {
  const ref = findSentryRef(issue.attachments);
  return { ...issue, sentryLink: ref?.sentryLink, sentryIssueId: ref?.sentryIssueId };
};

export const createFixtureLinearPort = (): LinearPort => ({
  ingest: async () => {
    const text = await Deno.readTextFile(fixtureUrl);
    const issues = JSON.parse(text) as readonly FixtureIssue[];
    return issues.map(enrich);
  },
});
