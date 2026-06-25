import type { EnrichmentSummary } from "../enrichment/summary.ts";

// The deep-dive chat (S12) reuses the SAME embedded agent the Pass uses (ADR 0005).
// The conversation is seeded with the selected Triage Item's grounding context so it
// starts grounded; MCP tools are wired host-side, so the browser never sees creds.
export type ChatGrounding = {
  readonly signalId: string;
  readonly strongKey: string;
  // Issue context (identifiers + titles) so the agent knows what it is deep-diving.
  readonly issues: readonly { readonly identifier: string | null; readonly title: string | null }[];
  // The Signal's EnrichmentSummary (root cause + sentry metrics), if enriched.
  readonly enrichment: EnrichmentSummary | null;
};

export type ChatMessage = {
  readonly role: "user" | "assistant";
  readonly content: string;
};

export type ChatTurnInput = {
  readonly grounding: ChatGrounding;
  readonly messages: readonly ChatMessage[];
};

// Streamed to the client so the chat panel can render text + tool calls inline.
// `tool_call` is the observable MCP tool invocation the agent makes (ADR 0005:
// MCP host-side). `done` carries the final assistant text + how it was produced.
export type ChatEvent =
  | { readonly type: "text"; readonly delta: string }
  | {
    readonly type: "tool_call";
    readonly name: string;
    readonly input: Readonly<Record<string, unknown>>;
  }
  | { readonly type: "done"; readonly answeredBy: "claude" | "stub" };

// The reusable chat capability. Real impl drives the embedded agent's stream;
// the stub echoes a deterministic grounded response so dev + tests run with zero
// creds. Same selection rule as the analyzer (S03) and drafter (S11).
export type ChatStreamer = {
  readonly stream: (input: ChatTurnInput) => AsyncIterable<ChatEvent>;
};
