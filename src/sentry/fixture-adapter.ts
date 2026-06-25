import type { SentryIssueData, SentryPort, SentryResource } from "./port.ts";

type FixtureFile = {
  readonly issue: SentryIssueData;
  readonly resource: SentryResource;
};

const loadFixture = async (sentryIssueId: string): Promise<FixtureFile> => {
  const url = new URL(`./fixtures/${sentryIssueId}.json`, import.meta.url);
  try {
    const text = await Deno.readTextFile(url);
    return JSON.parse(text) as FixtureFile;
  } catch {
    throw new Error(`No Sentry fixture for issue id ${sentryIssueId}`);
  }
};

export const createFixtureSentryPort = (): SentryPort => ({
  getIssue: async (sentryIssueId) => (await loadFixture(sentryIssueId)).issue,
  getResource: async (sentryIssueId) => (await loadFixture(sentryIssueId)).resource,
});
