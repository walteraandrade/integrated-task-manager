import { Client } from "npm:@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { SentryIssueData, SentryPort, SentryResource } from "./port.ts";

export type SentryMcpConfig = {
  readonly url: string;
};

type McpIssue = {
  readonly id?: string;
  readonly shortId?: string;
  readonly title?: string;
  readonly status?: string | null;
  readonly category?: string | null;
  readonly userCount?: number | null;
  readonly count?: number | null;
  readonly events?: number | null;
  readonly firstSeen?: string | null;
  readonly lastSeen?: string | null;
  readonly culprit?: string | null;
};

type McpResource = {
  readonly fingerprint?: string | readonly string[] | null;
  readonly stacktrace?: string | null;
};

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const fingerprint = (value: McpResource["fingerprint"]): string | null => {
  if (Array.isArray(value)) return value.join(":");
  return str(value);
};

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

const firstIssue = (structured: unknown): McpIssue | undefined => {
  if (Array.isArray(structured)) return structured[0] as McpIssue | undefined;
  const issues = (structured as { issues?: unknown })?.issues;
  if (Array.isArray(issues)) return issues[0] as McpIssue | undefined;
  return structured as McpIssue | undefined;
};

const toIssueData = (sentryIssueId: string, issue: McpIssue): SentryIssueData => ({
  sentryIssueId,
  title: str(issue.title) ?? "",
  status: str(issue.status),
  category: str(issue.category),
  userCount: num(issue.userCount),
  events: num(issue.events) ?? num(issue.count),
  firstSeen: str(issue.firstSeen),
  lastSeen: str(issue.lastSeen),
  culprit: str(issue.culprit),
});

const toResource = (resource: McpResource): SentryResource => ({
  fingerprint: fingerprint(resource.fingerprint),
  stacktrace: str(resource.stacktrace),
});

const withClient = async <T>(
  config: SentryMcpConfig,
  fn: (client: Client) => Promise<T>,
): Promise<T> => {
  const client = new Client({ name: "integrated-task-manager", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(config.url));
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
};

export const createMcpSentryPort = (config: SentryMcpConfig): SentryPort => ({
  getIssue: (sentryIssueId) =>
    withClient(config, async (client) => {
      const result = await client.callTool({
        name: "search_issues",
        arguments: { query: `issue:${sentryIssueId}` },
      });
      const issue = firstIssue(extractStructured(result));
      if (!issue) throw new Error(`Sentry issue ${sentryIssueId} not found via MCP`);
      return toIssueData(sentryIssueId, issue);
    }),
  getResource: (sentryIssueId) =>
    withClient(config, async (client) => {
      const result = await client.callTool({
        name: "get_sentry_resource",
        arguments: { issueId: sentryIssueId },
      });
      const structured = extractStructured(result) as McpResource | undefined;
      return toResource(structured ?? {});
    }),
});
