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
import { useClaudeCli } from "./claude-cli.ts";

export type { RootCauseAnalyzer, RootCauseInput, RootCauseSummary } from "./analyzer.ts";
export type { CaptureScope, DraftInput, DraftResult, IssueDrafter } from "./drafter.ts";
export type {
  ChatEvent,
  ChatGrounding,
  ChatMessage,
  ChatStreamer,
  ChatTurnInput,
} from "./chat.ts";
export { createStubAnalyzer } from "./stub-analyzer.ts";
export { createStubDrafter } from "./stub-drafter.ts";
export { createStubChatStreamer } from "./stub-chat-streamer.ts";
export { claudeAvailable, useClaudeCli } from "./claude-cli.ts";

// ADR 0007: the analyzer is PURE reasoning over already-fetched inputs (no MCP),
// driven by `claude -p`. claude-cli by default when available; stub offline / tests.
export const selectRootCauseAnalyzer = (config: Config): RootCauseAnalyzer =>
  useClaudeCli(config) ? createClaudeAnalyzer() : createStubAnalyzer();

// Same selection rule for the issue drafter (S11): pure reasoning via `claude -p`.
export const selectIssueDrafter = (config: Config): IssueDrafter =>
  useClaudeCli(config) ? createClaudeDrafter() : createStubDrafter();

// Same selection rule for the deep-dive chat (S12): `claude -p` streaming with
// Linear/Sentry/PostHog READ tools allowed; stub echoes a grounded response offline.
export const selectChatStreamer = (config: Config): ChatStreamer =>
  useClaudeCli(config) ? createClaudeChatStreamer() : createStubChatStreamer();
