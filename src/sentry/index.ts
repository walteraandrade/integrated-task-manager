import type { Config } from "../config.ts";
import type { SentryPort } from "./port.ts";
import { createFixtureSentryPort } from "./fixture-adapter.ts";
import { createClaudeSentryPort } from "./claude-adapter.ts";
import { useClaudeCli } from "../agent/claude-cli.ts";

export type { SentryIssueData, SentryPort, SentryResource } from "./port.ts";

// ADR 0007: claude-cli adapter by default when `claude` is available; else fixtures.
export const selectSentryPort = (config: Config): SentryPort =>
  useClaudeCli(config) ? createClaudeSentryPort() : createFixtureSentryPort();
