import type { ChatEvent, ChatStreamer, ChatTurnInput } from "./chat.ts";

const chunk = (text: string): readonly string[] => {
  const words = text.split(/(\s+)/).filter((w) => w.length > 0);
  return words.length > 0 ? words : [text];
};

// Build a deterministic answer grounded in the seeded Triage Item context: the
// Signal key, the issues, and (when enriched) the Sentry metrics + root cause.
const groundedAnswer = (input: ChatTurnInput): string => {
  const { grounding } = input;
  const last = [...input.messages].reverse().find((m) => m.role === "user");
  const e = grounding.enrichment;
  const lines: string[] = [];
  lines.push(
    `Deep-diving Signal ${grounding.strongKey} (no Anthropic API key — stub).`,
  );
  if (last) lines.push(`You asked: "${last.content.trim()}".`);
  const issue = grounding.issues[0];
  if (issue) {
    lines.push(`Issue ${issue.identifier ?? "?"}: ${issue.title ?? "(no title)"}.`);
  }
  if (e && !e.skipped && e.sentry) {
    lines.push(
      `Sentry reports "${e.sentry.title}" — ${e.sentry.events ?? "?"} events affecting ` +
        `${e.sentry.userCount ?? "?"} users, last seen ${e.sentry.lastSeen ?? "unknown"}` +
        `${e.sentry.culprit ? `, culprit ${e.sentry.culprit}` : ""}.`,
    );
  }
  if (e?.rootCause) {
    lines.push(`Root cause (${e.rootCauseBy}): ${e.rootCause}`);
  } else if (e?.skipped) {
    lines.push(`Not enriched — ${e.reason ?? "no Sentry reference"}.`);
  } else {
    lines.push("Enrich this Signal first to ground the analysis in Sentry metrics.");
  }
  return lines.join(" ");
};

export const createStubChatStreamer = (): ChatStreamer => ({
  // deno-lint-ignore require-await
  stream: async function* (input: ChatTurnInput): AsyncIterable<ChatEvent> {
    const e = input.grounding.enrichment;
    // Emit a representative MCP tool-call event so the UI can render it inline.
    // Real impl emits the actual host-side MCP invocations (ADR 0005).
    if (e && !e.skipped && e.sentry) {
      yield {
        type: "tool_call",
        name: "sentry.get_issue",
        input: { issueId: e.sentry.sentryIssueId },
      };
    }
    for (const delta of chunk(groundedAnswer(input))) {
      yield { type: "text", delta };
    }
    yield { type: "done", answeredBy: "stub" };
  },
});
