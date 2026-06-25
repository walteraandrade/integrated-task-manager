import type { RootCauseAnalyzer, RootCauseInput, RootCauseSummary } from "./analyzer.ts";
import { claudeJson } from "./claude-cli.ts";

// Root-cause analysis via the Claude Code CLI (ADR 0007). PURE reasoning over the
// already-fetched sentry/posthog/issue inputs — NO MCP tools. There is no Seer
// access; Claude performs the analysis Seer would.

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
  lines.push(
    "",
    'Give the root cause. Return ONLY strict JSON: {"rootCause":string}.',
  );
  return lines.join("\n");
};

export const createClaudeAnalyzer = (): RootCauseAnalyzer => ({
  analyze: async (input: RootCauseInput): Promise<RootCauseSummary> => {
    const result = await claudeJson(buildPrompt(input), {
      systemPrompt: SYSTEM,
      signal: input.signal,
    });
    const rootCause = (result as { rootCause?: unknown })?.rootCause;
    return {
      rootCause: typeof rootCause === "string" ? rootCause : "",
      analyzedBy: "claude",
    };
  },
});
