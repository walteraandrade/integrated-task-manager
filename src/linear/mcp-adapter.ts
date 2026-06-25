import { Client } from "npm:@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  CreatedIssue,
  LinearPort,
  RawLinearAttachment,
  RawLinearIssue,
} from "./port.ts";
import { findSentryRef } from "./sentry-link.ts";

export type LinearMcpConfig = {
  readonly url: string;
};

type McpLabel = { readonly name?: string } | string;

type McpAttachment = {
  readonly id?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly url?: string;
  readonly sourceType?: string;
};

type McpIssue = {
  readonly id: string;
  readonly identifier: string;
  readonly title?: string;
  readonly priority?: number | null;
  readonly labels?: readonly McpLabel[];
  readonly state?: { readonly name?: string } | null;
  readonly status?: string | null;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly attachments?: readonly McpAttachment[];
};

const labelName = (label: McpLabel): string =>
  typeof label === "string" ? label : (label.name ?? "");

const toAttachment = (a: McpAttachment): RawLinearAttachment | undefined =>
  a.url
    ? { id: a.id, title: a.title, subtitle: a.subtitle, url: a.url, sourceType: a.sourceType }
    : undefined;

const mapIssue = (issue: McpIssue): RawLinearIssue => {
  const attachments = (issue.attachments ?? [])
    .map(toAttachment)
    .filter((a): a is RawLinearAttachment => a !== undefined);
  const ref = findSentryRef(attachments);
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title ?? "",
    priority: issue.priority ?? null,
    labels: (issue.labels ?? []).map(labelName).filter((n) => n.length > 0),
    status: issue.state?.name ?? issue.status ?? null,
    createdAt: issue.createdAt ?? new Date().toISOString(),
    updatedAt: issue.updatedAt ?? new Date().toISOString(),
    attachments,
    sentryLink: ref?.sentryLink,
    sentryIssueId: ref?.sentryIssueId,
  };
};

const extractIssues = (result: unknown): readonly McpIssue[] => {
  const content = result as { structuredContent?: unknown; content?: unknown };
  const structured = content.structuredContent;
  if (Array.isArray(structured)) return structured as McpIssue[];
  if (structured && Array.isArray((structured as { issues?: unknown }).issues)) {
    return (structured as { issues: McpIssue[] }).issues;
  }
  const blocks = Array.isArray(content.content) ? content.content : [];
  for (const block of blocks) {
    if (block?.type === "text" && typeof block.text === "string") {
      try {
        const parsed = JSON.parse(block.text);
        if (Array.isArray(parsed)) return parsed as McpIssue[];
        if (Array.isArray(parsed?.issues)) return parsed.issues as McpIssue[];
      } catch {
        // ignore non-JSON text blocks
      }
    }
  }
  return [];
};

const withClient = async <T>(
  config: LinearMcpConfig,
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

const extractCommentId = (result: unknown): string => {
  const content = result as { structuredContent?: unknown; content?: unknown };
  const structured = content.structuredContent as { id?: string; commentId?: string } | undefined;
  const id = structured?.id ?? structured?.commentId;
  if (typeof id === "string") return id;
  const blocks = Array.isArray(content.content) ? content.content : [];
  for (const block of blocks) {
    if (block?.type === "text" && typeof block.text === "string") {
      try {
        const parsed = JSON.parse(block.text) as { id?: string; commentId?: string };
        if (typeof parsed.id === "string") return parsed.id;
        if (typeof parsed.commentId === "string") return parsed.commentId;
      } catch {
        // ignore non-JSON text blocks
      }
    }
  }
  return "";
};

// The Linear state a Captured Task is closed into (trivial "did it, recording it"
// + an aged task the lead clears). Mirrors ACTIONABLE_STATUS in writeback.
export const CLOSED_STATUS = "Done";

const extractCreatedIssue = (result: unknown): CreatedIssue => {
  const content = result as { structuredContent?: unknown; content?: unknown };
  const fromObj = (o: unknown): CreatedIssue | undefined => {
    const r = o as { id?: string; identifier?: string; issue?: unknown } | undefined;
    if (r?.issue) return fromObj(r.issue);
    if (typeof r?.id === "string") {
      return { issueId: r.id, identifier: r.identifier ?? r.id };
    }
    return undefined;
  };
  const structured = fromObj(content.structuredContent);
  if (structured) return structured;
  const blocks = Array.isArray(content.content) ? content.content : [];
  for (const block of blocks) {
    if (block?.type === "text" && typeof block.text === "string") {
      try {
        const parsed = fromObj(JSON.parse(block.text));
        if (parsed) return parsed;
      } catch {
        // ignore non-JSON text blocks
      }
    }
  }
  return { issueId: "", identifier: "" };
};

export const createMcpLinearPort = (config: LinearMcpConfig): LinearPort => ({
  ingest: () =>
    withClient(config, async (client) => {
      const result = await client.callTool({
        name: "list_issues",
        arguments: { query: "error stream triage" },
      });
      return extractIssues(result).map(mapIssue);
    }),
  addComment: (issueId, body) =>
    withClient(config, async (client) => {
      const result = await client.callTool({
        name: "save_comment",
        arguments: { issueId, body },
      });
      return { commentId: extractCommentId(result) };
    }),
  setStatus: (issueId, status) =>
    withClient(config, async (client) => {
      await client.callTool({
        name: "save_issue",
        arguments: { id: issueId, state: status },
      });
    }),
  setAssignee: (issueId, assignee) =>
    withClient(config, async (client) => {
      await client.callTool({
        name: "save_issue",
        arguments: { id: issueId, assignee },
      });
    }),
  createIssue: (draft) =>
    withClient(config, async (client) => {
      const result = await client.callTool({
        name: "save_issue",
        arguments: { title: draft.title, description: draft.body },
      });
      return extractCreatedIssue(result);
    }),
  closeIssue: (issueId) =>
    withClient(config, async (client) => {
      await client.callTool({
        name: "save_issue",
        arguments: { id: issueId, state: CLOSED_STATUS },
      });
    }),
});
