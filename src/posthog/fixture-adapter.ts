import type { PostHogImpact, PostHogPort } from "./port.ts";

type ImpactTable = Readonly<Record<string, PostHogImpact>>;

const fixtureUrl = new URL("./fixtures/impact.json", import.meta.url);

export const createFixturePostHogPort = (): PostHogPort => ({
  lookupImpact: async (hints) => {
    if (!hints.sentryIssueId) return undefined;
    const text = await Deno.readTextFile(fixtureUrl);
    const table = JSON.parse(text) as ImpactTable;
    return table[hints.sentryIssueId];
  },
});
