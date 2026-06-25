import { EventType, type StreamChunk, type UIMessage } from "@tanstack/ai/client";
import type { ChatFetcher, ChatFetcherInput } from "@tanstack/ai-client";

// Our backend SSE event shapes (src/agent/chat.ts). The endpoint is kept clean and
// minimal; we adapt to the AG-UI protocol TanStack AI expects here on the client.
type BackendEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; name: string; input: Record<string, unknown> }
  | { type: "done"; answeredBy: "claude" | "stub" }
  | { type: "error"; message: string };

const textOf = (msg: UIMessage): string =>
  msg.parts
    .filter((p): p is { type: "text"; content: string } => p.type === "text")
    .map((p) => p.content)
    .join("");

// Map the TanStack AI UIMessages back to the plain {role, content} our endpoint
// takes. Credentials are NEVER part of this body — the host reads them from env.
const toBackendMessages = (
  messages: ReadonlyArray<UIMessage>,
): ReadonlyArray<{ role: "user" | "assistant"; content: string }> =>
  messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role as "user" | "assistant", content: textOf(m) }))
    .filter((m) => m.content.length > 0);

async function* parseSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<BackendEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 2);
      const line = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      try {
        yield JSON.parse(line.slice(5).trim()) as BackendEvent;
      } catch {
        // ignore malformed frames
      }
    }
  }
}

// A ChatFetcher returning AG-UI StreamChunks. The selected Triage Item's signalKey
// is read from the fetcher input's `data` (forwarded by useChat via forwardedProps).
export const createChatFetcher = (signalKey: string): ChatFetcher =>
  async function* (
    input: ChatFetcherInput,
    options: { signal: AbortSignal },
  ): AsyncIterable<StreamChunk> {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: options.signal,
      body: JSON.stringify({
        signalKey,
        messages: toBackendMessages(input.messages),
      }),
    });
    if (!res.ok || !res.body) {
      yield { type: EventType.RUN_ERROR, message: `chat failed: ${res.status}`, runId: input.runId };
      return;
    }

    yield { type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId };
    const messageId = `${input.runId}-msg`;
    let textOpen = false;
    let toolSeq = 0;

    for await (const event of parseSse(res.body)) {
      if (event.type === "tool_call") {
        // Render the host-side MCP tool call inline (ADR 0005).
        const toolCallId = `${input.runId}-tool-${toolSeq++}`;
        yield {
          type: EventType.TOOL_CALL_START,
          toolCallId,
          toolCallName: event.name,
          toolName: event.name,
          parentMessageId: messageId,
        };
        yield { type: EventType.TOOL_CALL_ARGS, toolCallId, delta: JSON.stringify(event.input) };
        yield { type: EventType.TOOL_CALL_END, toolCallId };
      } else if (event.type === "text") {
        if (!textOpen) {
          yield { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" };
          textOpen = true;
        }
        yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: event.delta };
      } else if (event.type === "error") {
        yield { type: EventType.RUN_ERROR, message: event.message, runId: input.runId };
        return;
      }
    }

    if (textOpen) yield { type: EventType.TEXT_MESSAGE_END, messageId };
    yield { type: EventType.RUN_FINISHED, threadId: input.threadId, runId: input.runId };
  };
