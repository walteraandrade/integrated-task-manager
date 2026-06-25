import { Client } from "npm:@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { PostHogImpact, PostHogPort } from "./port.ts";

export type PostHogMcpConfig = {
  readonly url: string;
};

type McpIssue = {
  readonly occurrences?: number | null;
  readonly count?: number | null;
  readonly users?: number | null;
  readonly userCount?: number | null;
  readonly sessions?: number | null;
  readonly sessionCount?: number | null;
  readonly firstSeen?: string | null;
  readonly lastSeen?: string | null;
};

const num = (...values: unknown[]): number | null => {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
};

const str = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const extractStructured = (result: unknown): unknown => {
  const content = result as { structuredContent?: unknown; content?: unknown };
  if (content.structuredContent !== undefined) return content.structuredContent;
  const blocks = Array.isArray(content.content) ? content.content : [];
  for (const block of blocks) {
    if (block?.type === "text" && typeof block.text === "string") {
      try {
        return JSON.parse(block.text);
      } catch {
        // ignore non-JSON text blocks
      }
    }
  }
  return undefined;
};

const firstMatch = (structured: unknown): McpIssue | undefined => {
  if (Array.isArray(structured)) return structured[0] as McpIssue | undefined;
  const issues = (structured as { issues?: unknown })?.issues;
  if (Array.isArray(issues)) return issues[0] as McpIssue | undefined;
  return undefined;
};

const toImpact = (issue: McpIssue): PostHogImpact => ({
  occurrences: num(issue.occurrences, issue.count),
  users: num(issue.users, issue.userCount),
  sessions: num(issue.sessions, issue.sessionCount),
  firstSeen: str(issue.firstSeen),
  lastSeen: str(issue.lastSeen),
});

export const createMcpPostHogPort = (config: PostHogMcpConfig): PostHogPort => ({
  // Best-effort heuristic search by title; absence is expected and swallowed.
  lookupImpact: async (hints) => {
    const query = hints.title ?? hints.culprit;
    if (!query) return undefined;
    const client = new Client({ name: "integrated-task-manager", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(config.url));
    try {
      await client.connect(transport);
      const result = await client.callTool({
        name: "error_tracking_search",
        arguments: { query },
      });
      const issue = firstMatch(extractStructured(result));
      return issue ? toImpact(issue) : undefined;
    } catch {
      return undefined;
    } finally {
      await client.close().catch(() => {});
    }
  },
});
