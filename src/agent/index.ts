import type { Config } from "../config.ts";
import type { RootCauseAnalyzer } from "./analyzer.ts";
import type { IssueDrafter } from "./drafter.ts";
import type { ChatStreamer } from "./chat.ts";
import { createClaudeAnalyzer } from "./claude-analyzer.ts";
import { createStubAnalyzer } from "./stub-analyzer.ts";
import { createClaudeDrafter } from "./claude-drafter.ts";
import { createStubDrafter } from "./stub-drafter.ts";
import { createClaudeChatStreamer } from "./claude-chat-streamer.ts";
import { createStubChatStreamer } from "./stub-chat-streamer.ts";

export type { RootCauseAnalyzer, RootCauseInput, RootCauseSummary } from "./analyzer.ts";
export type { CaptureScope, DraftInput, DraftResult, IssueDrafter } from "./drafter.ts";
export type {
  ChatEvent,
  ChatGrounding,
  ChatMessage,
  ChatStreamer,
  ChatTurnInput,
} from "./chat.ts";
export { createEmbeddedAgent } from "./embedded-agent.ts";
export { createStubAnalyzer } from "./stub-analyzer.ts";
export { createStubDrafter } from "./stub-drafter.ts";
export { createStubChatStreamer } from "./stub-chat-streamer.ts";

// Default to the stub when ANTHROPIC_API_KEY is absent, so `deno task start`
// + enrich works with zero creds.
export const selectRootCauseAnalyzer = (config: Config): RootCauseAnalyzer => {
  if (config.anthropicApiKey) {
    return createClaudeAnalyzer(config.anthropicApiKey);
  }
  return createStubAnalyzer();
};

// Same selection rule for the issue drafter (S11): stub default when no API key,
// so manual capture + drafting works with zero creds.
export const selectIssueDrafter = (config: Config): IssueDrafter => {
  if (config.anthropicApiKey) {
    return createClaudeDrafter(config.anthropicApiKey);
  }
  return createStubDrafter();
};

// Same selection rule for the deep-dive chat (S12): stub default when no API key,
// so `deno task start` + the chat UI work out of the box. The real streamer drives
// the SAME embedded agent the Pass uses (ADR 0005); the stub echoes a deterministic
// grounded response. Credentials are read from env only — never from the client.
export const selectChatStreamer = (config: Config): ChatStreamer => {
  if (config.anthropicApiKey) {
    return createClaudeChatStreamer(config.anthropicApiKey);
  }
  return createStubChatStreamer();
};
