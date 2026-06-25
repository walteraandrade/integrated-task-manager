import Anthropic from "npm:@anthropic-ai/sdk";
import type { RootCauseInput } from "./analyzer.ts";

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
  };
};
