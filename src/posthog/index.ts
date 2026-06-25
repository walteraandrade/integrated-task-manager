import type { Config } from "../config.ts";
import type { PostHogPort } from "./port.ts";
import { createFixturePostHogPort } from "./fixture-adapter.ts";
import { createClaudePostHogPort } from "./claude-adapter.ts";
import { useClaudeCli } from "../agent/claude-cli.ts";

export type { PostHogCorrelationHints, PostHogImpact, PostHogPort } from "./port.ts";

// ADR 0007: claude-cli adapter by default when `claude` is available; else fixtures.
// PostHog correlation is best-effort either way (ADR 0001).
export const selectPostHogPort = (config: Config): PostHogPort =>
  useClaudeCli(config) ? createClaudePostHogPort() : createFixturePostHogPort();
