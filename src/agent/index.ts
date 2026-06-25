import type { Config } from "../config.ts";
import type { RootCauseAnalyzer } from "./analyzer.ts";
import { createClaudeAnalyzer } from "./claude-analyzer.ts";
import { createStubAnalyzer } from "./stub-analyzer.ts";

export type {
  RootCauseAnalyzer,
  RootCauseInput,
  RootCauseSummary,
} from "./analyzer.ts";
export { createEmbeddedAgent } from "./embedded-agent.ts";
export { createStubAnalyzer } from "./stub-analyzer.ts";

// Default to the stub when ANTHROPIC_API_KEY is absent, so `deno task start`
// + enrich works with zero creds.
export const selectRootCauseAnalyzer = (config: Config): RootCauseAnalyzer => {
  if (config.anthropicApiKey) {
    return createClaudeAnalyzer(config.anthropicApiKey);
  }
  return createStubAnalyzer();
};
