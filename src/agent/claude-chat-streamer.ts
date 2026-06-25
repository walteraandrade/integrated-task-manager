import type { ChatEvent, ChatStreamer, ChatTurnInput } from "./chat.ts";
import { createEmbeddedAgent } from "./embedded-agent.ts";

export const createClaudeChatStreamer = (apiKey: string): ChatStreamer => {
  const agent = createEmbeddedAgent({ apiKey });
  return {
    stream: (input: ChatTurnInput): AsyncIterable<ChatEvent> => agent.streamChat(input),
  };
};
