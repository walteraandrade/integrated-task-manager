import type { Config } from "../config.ts";
import type { PostHogPort } from "./port.ts";
import { createFixturePostHogPort } from "./fixture-adapter.ts";
import { createMcpPostHogPort } from "./mcp-adapter.ts";

export type { PostHogCorrelationHints, PostHogImpact, PostHogPort } from "./port.ts";

export const selectPostHogPort = (config: Config): PostHogPort => {
  if (config.posthogMcpUrl) {
    return createMcpPostHogPort({ url: config.posthogMcpUrl });
  }
  return createFixturePostHogPort();
};
