import type { PostHogImpact, PostHogPort } from "./port.ts";
import { claudeJson } from "../agent/claude-cli.ts";

// PostHog via the Claude Code CLI (ADR 0007). Best-effort impact correlation —
// there is no join key from Linear to PostHog (ADR 0001), so absence/failure is
// expected and swallowed (return undefined).

const READ_TOOLS = ["mcp__plugin_posthog_posthog"];

const num = (...values: unknown[]): number | null => {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
};

const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;

const prompt = (query: string): string =>
  [
    "Best-effort: search PostHog error tracking for an issue matching this title/culprit.",
    `Query: ${query}`,
    "If you find a confident match, return ONLY strict JSON:",
    '{"occurrences":number|null,"users":number|null,"sessions":number|null,',
    '"firstSeen":string|null,"lastSeen":string|null}.',
    'If there is no confident match, return ONLY: {"match":false}.',
  ].join(" ");

export const mapImpact = (result: unknown): PostHogImpact | undefined => {
  const r = result as Record<string, unknown> | null | undefined;
  if (!r || r.match === false) return undefined;
  const impact: PostHogImpact = {
    occurrences: num(r.occurrences, r.count),
    users: num(r.users, r.userCount),
    sessions: num(r.sessions, r.sessionCount),
    firstSeen: str(r.firstSeen),
    lastSeen: str(r.lastSeen),
  };
  const empty = impact.occurrences === null && impact.users === null && impact.sessions === null &&
    impact.firstSeen === null && impact.lastSeen === null;
  return empty ? undefined : impact;
};

export const createClaudePostHogPort = (): PostHogPort => ({
  lookupImpact: async (hints) => {
    const query = hints.title ?? hints.culprit;
    if (!query) return undefined;
    try {
      const result = await claudeJson(prompt(query), { allowedTools: READ_TOOLS });
      return mapImpact(result);
    } catch {
      return undefined;
    }
  },
});
