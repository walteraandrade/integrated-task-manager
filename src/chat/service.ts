import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { listTriageItems } from "../signal/store.ts";
import { getEnrichment } from "../enrichment/store.ts";
import { selectChatStreamer } from "../agent/index.ts";
import type { ChatEvent, ChatGrounding, ChatMessage } from "../agent/index.ts";

export type ChatRequest = {
  readonly signalKey: string;
  readonly messages: readonly ChatMessage[];
};

// Seed the agent with the selected Signal's grounding: its EnrichmentSummary (root
// cause + sentry metrics) + basic issue context, so the conversation starts grounded.
export const buildGrounding = (db: Db, signalKey: string): ChatGrounding | undefined => {
  const item = listTriageItems(db).find((i) => i.signalId === signalKey);
  if (!item) return undefined;
  return {
    signalId: item.signalId,
    strongKey: item.strongKey,
    issues: item.issues.map((i) => ({ identifier: i.identifier, title: i.title })),
    enrichment: getEnrichment(db, item.signalId) ?? null,
  };
};

// Drive the embedded agent (real-vs-stub selected the same way S03/S11 do). The
// browser sends only messages + the Signal id — NEVER credentials (read from env).
export const streamChat = (
  db: Db,
  config: Config,
  request: ChatRequest,
): AsyncIterable<ChatEvent> | undefined => {
  const grounding = buildGrounding(db, request.signalKey);
  if (!grounding) return undefined;
  return selectChatStreamer(config).stream({ grounding, messages: request.messages });
};
