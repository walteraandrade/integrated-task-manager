import { useMemo, useState } from "react";
import { useChat } from "@tanstack/ai-react";
import type { MessagePart, UIMessage } from "@tanstack/ai/client";
import { createChatFetcher } from "./transport";
import "./ChatPanel.css";

// Render the streamed assistant text + any inline MCP tool calls (ADR 0005: the
// agent's host-side tool invocations are observable to the client).
function MessageParts({ parts }: { parts: ReadonlyArray<MessagePart> }) {
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === "text") {
          return (
            <span key={i} className="chat-panel__text">
              {part.content}
            </span>
          );
        }
        if (part.type === "tool-call") {
          return (
            <div key={i} className="chat-panel__tool">
              MCP tool call:{" "}
              <span className="chat-panel__tool-name">{part.name}</span>(
              {part.arguments || "{}"})
            </div>
          );
        }
        return null;
      })}
    </>
  );
}

function Bubble({ message }: { message: UIMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      className={`chat-panel__msg ${
        isUser ? "chat-panel__msg--user" : "chat-panel__msg--assistant"
      }`}
    >
      <div className="chat-panel__bubble">
        <MessageParts parts={message.parts} />
      </div>
    </div>
  );
}

// The deep-dive chat for a selected Triage Item. Streams from the SAME embedded
// agent the Pass uses (host-side), renders MCP tool calls inline. Keyed on
// signalKey so opening a different item gets a fresh ChatClient.
export function ChatPanel({ signalKey, strongKey }: { signalKey: string; strongKey: string }) {
  const fetcher = useMemo(() => createChatFetcher(signalKey), [signalKey]);
  const { messages, sendMessage, isLoading, error } = useChat({ fetcher });
  const [draft, setDraft] = useState("");

  const submit = () => {
    const text = draft.trim();
    if (!text || isLoading) return;
    setDraft("");
    void sendMessage(text);
  };

  const canSend = !isLoading && draft.trim().length > 0;

  return (
    <div className="chat-panel">
      <div className="chat-panel__head">
        <span className="chat-panel__title">Deep-dive chat</span>
        <span className="chat-panel__key">{strongKey}</span>
      </div>

      <div className="chat-panel__log">
        {messages.length === 0 && !isLoading && (
          <p className="empty">
            Ask about this Signal — the agent is seeded with its enrichment context.
          </p>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        {isLoading && (
          <div className="chat-panel__status" aria-live="polite">
            <span className="chat-panel__dot" aria-hidden="true" />
            Thinking…
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="chat-panel__error">
          Chat failed: {String(error)}
        </p>
      )}

      <div className="chat-panel__compose">
        <textarea
          className="chat-panel__input"
          rows={1}
          value={draft}
          disabled={isLoading}
          placeholder="e.g. what's the root cause and who is affected?"
          aria-label={`Ask about ${strongKey}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          type="button"
          className="btn btn--primary"
          onClick={submit}
          disabled={!canSend}
        >
          {isLoading ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}
