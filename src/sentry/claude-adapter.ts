import type { SentryIssueData, SentryPort, SentryResource } from "./port.ts";
import { claudeJson } from "../agent/claude-cli.ts";

// Sentry via the Claude Code CLI (ADR 0007). Read-only: search_issues for metrics,
// get_sentry_resource for fingerprint/stacktrace. Maps the strict-JSON result to
// the existing SentryIssueData / SentryResource shapes.

// Coarse server prefix for the read path: a narrow per-tool allowlist makes the
// model stall (permission-pending) the moment it reaches for a sibling read tool
// (e.g. get_sentry_resource while answering an issue lookup). The prefix keeps the
// read flow unblocked. Writes are never requested by these prompts. (ADR 0007.)
const READ_TOOLS = ["mcp__sentry"];

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;

const issuePrompt = (sentryIssueId: string): string =>
  [
    `Look up the Sentry issue with id ${sentryIssueId}.`,
    "Return ONLY strict JSON (no prose, no code fences):",
    '{"title":string,"status":string|null,"category":string|null,',
    '"userCount":number|null,"events":number|null,"firstSeen":string|null,',
    '"lastSeen":string|null,"culprit":string|null}.',
    "firstSeen/lastSeen are ISO-8601. events is the total event count.",
  ].join(" ");

const resourcePrompt = (sentryIssueId: string): string =>
  [
    `Fetch the Sentry resource detail for issue id ${sentryIssueId}.`,
    "Return ONLY strict JSON (no prose, no code fences):",
    '{"fingerprint":string|null,"stacktrace":string|null}.',
    "stacktrace is the most relevant stack frames as plain text.",
  ].join(" ");

export const mapIssueData = (sentryIssueId: string, result: unknown): SentryIssueData => {
  const r = (result ?? {}) as Record<string, unknown>;
  return {
    sentryIssueId,
    title: str(r.title) ?? "",
    status: str(r.status),
    category: str(r.category),
    userCount: num(r.userCount),
    events: num(r.events) ?? num(r.count),
    firstSeen: str(r.firstSeen),
    lastSeen: str(r.lastSeen),
    culprit: str(r.culprit),
  };
};

export const mapResource = (result: unknown): SentryResource => {
  const r = (result ?? {}) as Record<string, unknown>;
  const fp = r.fingerprint;
  return {
    fingerprint: Array.isArray(fp) ? fp.join(":") : str(fp),
    stacktrace: str(r.stacktrace),
  };
};

export const createClaudeSentryPort = (): SentryPort => ({
  getIssue: async (sentryIssueId) => {
    const result = await claudeJson(issuePrompt(sentryIssueId), { allowedTools: READ_TOOLS });
    return mapIssueData(sentryIssueId, result);
  },
  getResource: async (sentryIssueId) => {
    const result = await claudeJson(resourcePrompt(sentryIssueId), { allowedTools: READ_TOOLS });
    return mapResource(result);
  },
});
