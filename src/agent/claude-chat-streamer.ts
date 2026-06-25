import type { ChatEvent, ChatStreamer, ChatTurnInput } from "./chat.ts";
import { claudeStream } from "./claude-cli.ts";

// Deep-dive chat via the Claude Code CLI (ADR 0007, S12). Seeded with the selected
// Triage Item's enrichment grounding; Linear/Sentry/PostHog READ tools are allowed
// so the deep-dive can pull live data. Streams stream-json events mapped to ChatEvent.

const CHAT_SYSTEM = [
  "You are the triage assistant's embedded analyst, in an interactive deep-dive",
  "over ONE Triage Item. You are given that Signal's enrichment context (root",
  "cause + Sentry metrics) and issue context. Answer the lead's questions grounded",
  "in that evidence; use the host-side MCP tools (Sentry/PostHog/Linear) to fetch",
  "more when needed. Be concise. Do not invent code you cannot see; flag uncertainty.",
].join(" ");

// Coarse server prefixes so the deep-dive can range across each server's read
// tools without stalling on permission-pending. Linear is listed by specific read
// tools (it also exposes write tools under the same prefix that we must NOT allow
// in a read context). (ADR 0007.)
const READ_TOOLS = [
  "mcp__claude_ai_Linear__get_issue",
  "mcp__claude_ai_Linear__list_issues",
  "mcp__claude_ai_Linear__list_comments",
  "mcp__claude_ai_Linear__get_attachment",
  "mcp__sentry",
  "mcp__plugin_posthog_posthog",
];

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

// Flatten grounding + conversation into a single prompt. `claude -p` is one-shot
// (no multi-turn session reuse here), so the whole exchange is delivered in the prompt.
const buildPrompt = (input: ChatTurnInput): string =>
  [
    buildGroundingPrompt(input),
    "",
    "--- Conversation so far ---",
    ...input.messages.map((m) => `${m.role === "user" ? "Lead" : "You"}: ${m.content}`),
    "",
    "Answer the lead's latest message.",
  ].join("\n");

export const createClaudeChatStreamer = (): ChatStreamer => ({
  stream: (input: ChatTurnInput): AsyncIterable<ChatEvent> =>
    claudeStream(buildPrompt(input), { allowedTools: READ_TOOLS, systemPrompt: CHAT_SYSTEM }),
});
