import type { DraftInput, DraftResult, IssueDrafter } from "./drafter.ts";
import { createEmbeddedAgent } from "./embedded-agent.ts";
import { createStubDrafter } from "./stub-drafter.ts";

export const createClaudeDrafter = (apiKey: string): IssueDrafter => {
  const agent = createEmbeddedAgent({ apiKey });
  const fallback = createStubDrafter();
  return {
    draft: async (input: DraftInput): Promise<DraftResult> => {
      const drafts = await agent.draftIssues(input);
      // Never produce zero issues from a capture: fall back to the deterministic
      // drafter if the model returns nothing parseable.
      if (drafts.length === 0) return fallback.draft(input);
      return { drafts, draftedBy: "claude" };
    },
  };
};
