import Anthropic from "npm:@anthropic-ai/sdk";
import type { RootCauseInput } from "./analyzer.ts";
import type { DraftInput } from "./drafter.ts";
import type { IssueDraft } from "../linear/port.ts";
import type { ChatEvent, ChatTurnInput } from "./chat.ts";

export type EmbeddedAgentConfig = {
  readonly apiKey: string;
  readonly model?: string;
};

const MODEL = "claude-opus-4-8";

const SYSTEM = [
  "You are the triage assistant's embedded analyst. There is NO Seer access:",
  "you perform the root-cause analysis Seer would. You are given a Sentry issue's",
  "metrics and stacktrace (and optional PostHog impact). Reason out the most likely",
  "root cause from the stacktrace and culprit, grounded in the evidence shown.",
  "Be concise (a short paragraph). State the suspected cause and the line/frame it",
  "points to. Do not invent code you cannot see; flag uncertainty.",
].join(" ");

const buildPrompt = (input: RootCauseInput): string => {
  const { issue, sentry, posthog } = input;
  const lines = [
    `Linear issue: ${issue.identifier ?? "?"} — ${issue.title ?? "(no title)"}`,
    "",
    "Sentry:",
    `  title: ${sentry.data.title}`,
    `  status: ${sentry.data.status ?? "?"}`,
    `  category: ${sentry.data.category ?? "?"}`,
    `  users affected: ${sentry.data.userCount ?? "?"}`,
    `  events: ${sentry.data.events ?? "?"}`,
    `  first seen: ${sentry.data.firstSeen ?? "?"}`,
    `  last seen: ${sentry.data.lastSeen ?? "?"}`,
    `  culprit: ${sentry.data.culprit ?? "?"}`,
    `  fingerprint: ${sentry.resource.fingerprint ?? "?"}`,
    "",
    "Stacktrace:",
    sentry.resource.stacktrace ?? "(none provided)",
  ];
  if (posthog) {
    lines.push(
      "",
      "PostHog impact (best-effort correlation):",
      `  occurrences: ${posthog.occurrences ?? "?"}`,
      `  users: ${posthog.users ?? "?"}`,
      `  sessions: ${posthog.sessions ?? "?"}`,
    );
  }
  lines.push("", "Give the root cause.");
  return lines.join("\n");
};

// Per ADR 0004, Claude's role in the request stream is DRAFTING the resulting
// Linear Issue(s) from a manually-captured request — never ingesting chat. A
// trivial request yields one draft; a larger one is graduated into several.
const DRAFT_SYSTEM = [
  "You are the task manager's issue drafter. The lead has manually captured an",
  "external request (e.g. 'rotate the prod DB password'). Turn it into Linear",
  "Issue draft(s): a concise imperative title and a short actionable description.",
  "If scope is 'trivial', return exactly ONE draft. If scope is 'larger', break",
  "the request into SEVERAL focused issues (one self-contained unit of work each).",
  "Respond with ONLY a JSON array of {\"title\":string,\"body\":string}. No prose.",
].join(" ");

const buildDraftPrompt = (input: DraftInput): string =>
  [
    `Scope: ${input.scope}`,
    "",
    "Captured request:",
    input.requestText.trim(),
  ].join("\n");

const parseDrafts = (text: string): readonly IssueDraft[] => {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return [];
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((d): IssueDraft | null => {
        const r = d as { title?: unknown; body?: unknown };
        if (typeof r.title !== "string") return null;
        return { title: r.title, body: typeof r.body === "string" ? r.body : "" };
      })
      .filter((d): d is IssueDraft => d !== null);
  } catch {
    return [];
  }
};

// S12 deep-dive chat. Per ADR 0004 this is a CONVERSATION surface over the
// embedded agent — NOT chat ingestion of external requests. The agent is seeded
// with the selected Signal's grounding so the conversation starts grounded; MCP
// tools (Sentry/PostHog/Linear) are wired host-side via `tools` (ADR 0005), so
// the browser never sees credentials.
const CHAT_SYSTEM = [
  "You are the triage assistant's embedded analyst, in an interactive deep-dive",
  "over ONE Triage Item. You are given that Signal's enrichment context (root",
  "cause + Sentry metrics) and issue context. Answer the lead's questions grounded",
  "in that evidence; use the host-side MCP tools (Sentry/PostHog/Linear) to fetch",
  "more when needed. Be concise. Do not invent code you cannot see; flag uncertainty.",
].join(" ");

const buildGroundingPrompt = (input: ChatTurnInput): string => {
  const { grounding } = input;
  const e = grounding.enrichment;
  const lines = [
    `Triage Item: Signal ${grounding.strongKey}`,
    "Issues:",
    ...grounding.issues.map((i) => `  - ${i.identifier ?? "?"}: ${i.title ?? "(no title)"}`),
  ];
  if (e && !e.skipped && e.sentry) {
    lines.push(
      "",
      "Sentry:",
      `  title: ${e.sentry.title}`,
      `  users affected: ${e.sentry.userCount ?? "?"}`,
      `  events: ${e.sentry.events ?? "?"}`,
      `  last seen: ${e.sentry.lastSeen ?? "?"}`,
      `  culprit: ${e.sentry.culprit ?? "?"}`,
    );
    if (e.rootCause) lines.push("", `Root cause (${e.rootCauseBy}): ${e.rootCause}`);
    if (e.stacktraceExcerpt) lines.push("", "Stacktrace excerpt:", e.stacktraceExcerpt);
  } else if (e?.skipped) {
    lines.push("", `Not enriched: ${e.reason ?? "no Sentry reference"}`);
  } else {
    lines.push("", "This Signal has not been enriched yet.");
  }
  return lines.join("\n");
};

// The grounding is delivered as the first user turn (a stable prefix), followed by
// the actual conversation. Anthropic requires the first message to be `user`.
const toMessages = (input: ChatTurnInput): Anthropic.MessageParam[] => [
  { role: "user", content: buildGroundingPrompt(input) },
  { role: "assistant", content: "Grounded on this Triage Item. How can I help with the deep-dive?" },
  ...input.messages.map((m) => ({ role: m.role, content: m.content })),
];

const textOf = (message: Anthropic.Message): string =>
  message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

// The reusable embedded agent. S06 (Pass) and S12 (chat) import this module.
// Self-hosted loop, no time limit; MCP tools are wired host-side in later
// slices via `tools`. For S03 the inputs (stacktrace + events) are supplied
// directly, so a single analysis turn suffices.
export const createEmbeddedAgent = (config: EmbeddedAgentConfig) => {
  const client = new Anthropic({ apiKey: config.apiKey });
  const model = config.model ?? MODEL;

  return {
    analyzeRootCause: async (input: RootCauseInput): Promise<string> => {
      const stream = client.messages.stream({
        model,
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        system: SYSTEM,
        messages: [{ role: "user", content: buildPrompt(input) }],
      });
      const message = await stream.finalMessage();
      return textOf(message);
    },
    draftIssues: async (input: DraftInput): Promise<readonly IssueDraft[]> => {
      const stream = client.messages.stream({
        model,
        max_tokens: 4096,
        system: DRAFT_SYSTEM,
        messages: [{ role: "user", content: buildDraftPrompt(input) }],
      });
      const message = await stream.finalMessage();
      return parseDrafts(textOf(message));
    },
    // S12: stream a chat turn from the SAME embedded agent. Tool-call events are
    // surfaced so the UI can render host-side MCP invocations inline.
    streamChat: async function* (input: ChatTurnInput): AsyncIterable<ChatEvent> {
      const stream = client.messages.stream({
        model,
        max_tokens: 4096,
        thinking: { type: "adaptive" },
        system: CHAT_SYSTEM,
        messages: toMessages(input),
      });
      for await (const event of stream) {
        if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
          yield {
            type: "tool_call",
            name: event.content_block.name,
            input: (event.content_block.input ?? {}) as Record<string, unknown>,
          };
        } else if (
          event.type === "content_block_delta" && event.delta.type === "text_delta"
        ) {
          yield { type: "text", delta: event.delta.text };
        }
      }
      await stream.finalMessage();
      yield { type: "done", answeredBy: "claude" };
    },
  };
};
