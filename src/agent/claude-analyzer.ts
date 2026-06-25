import type { RootCauseAnalyzer, RootCauseInput, RootCauseSummary } from "./analyzer.ts";
import { createEmbeddedAgent } from "./embedded-agent.ts";

export const createClaudeAnalyzer = (apiKey: string): RootCauseAnalyzer => {
  const agent = createEmbeddedAgent({ apiKey });
  return {
    analyze: async (input: RootCauseInput): Promise<RootCauseSummary> => {
      const rootCause = await agent.analyzeRootCause(input);
      return { rootCause, analyzedBy: "claude" };
    },
  };
};
