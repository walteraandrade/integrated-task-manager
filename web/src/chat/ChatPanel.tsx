import { useMemo, useState } from "react";
import { useChat } from "@tanstack/ai-react";
import type { MessagePart, UIMessage } from "@tanstack/ai/client";
import { createChatFetcher } from "./transport";

// Render the streamed assistant text + any inline MCP tool calls (ADR 0005: the
// agent's host-side tool invocations are observable to the client).
function MessageParts({ parts }: { parts: ReadonlyArray<MessagePart> }) {
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === "text") {
          return <span key={i} style={{ whiteSpace: "pre-wrap" }}>{part.content}</span>;
        }
        if (part.type === "tool-call") {
          return (
            <div
              key={i}
              style={{
                margin: "4px 0",
                padding: "4px 8px",
                borderRadius: 4,
                background: "#eef2ff",
                border: "1px solid #c7d2fe",
                fontSize: 12,
                fontFamily: "monospace",
              }}
            >
              🔧 MCP tool call: <strong>{part.name}</strong>(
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
    <div style={{ display: "flex", justifyContent: isUser ? "flex-end" : "flex-start" }}>
      <div
        style={{
          maxWidth: "85%",
          margin: "4px 0",
          padding: "6px 10px",
          borderRadius: 8,
          background: isUser ? "#dbeafe" : "#f3f4f6",
          fontSize: 13,
        }}
      >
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

  return (
    <div style={{ marginTop: 8, borderTop: "1px dashed #ccc", paddingTop: 8 }}>
      <strong style={{ fontSize: 13 }}>Deep-dive chat — {strongKey}</strong>
      <div
        style={{
          marginTop: 6,
          maxHeight: 280,
          overflowY: "auto",
          padding: 6,
          background: "#fff",
          border: "1px solid #e5e7eb",
          borderRadius: 6,
        }}
      >
        {messages.length === 0 && (
          <p style={{ margin: 0, color: "#999", fontSize: 12 }}>
            Ask about this Signal — the agent is seeded with its enrichment context.
          </p>
        )}
        {messages.map((m) => <Bubble key={m.id} message={m} />)}
        {isLoading && <p style={{ margin: "4px 0", color: "#999", fontSize: 12 }}>Thinking…</p>}
      </div>
      {error && <p role="alert" style={{ fontSize: 12 }}>Chat failed: {String(error)}</p>}
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        <input
          type="text"
          value={draft}
          placeholder="e.g. what's the root cause and who is affected?"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
          style={{ flex: 1, fontFamily: "inherit" }}
        />
        <button onClick={submit} disabled={isLoading || draft.trim().length === 0}>
          {isLoading ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}
