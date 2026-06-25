import type { Config } from "../config.ts";
import type { SentryPort } from "./port.ts";
import { createFixtureSentryPort } from "./fixture-adapter.ts";
import { createMcpSentryPort } from "./mcp-adapter.ts";

export type { SentryIssueData, SentryPort, SentryResource } from "./port.ts";

export const selectSentryPort = (config: Config): SentryPort => {
  if (config.sentryMcpUrl) {
    return createMcpSentryPort({ url: config.sentryMcpUrl });
  }
  return createFixtureSentryPort();
};
