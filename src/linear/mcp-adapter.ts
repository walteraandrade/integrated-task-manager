import { Client } from "npm:@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { LinearPort, RawLinearAttachment, RawLinearIssue } from "./port.ts";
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
  const content = (result as { structuredContent?: unknown; content?: unknown });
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

export const createMcpLinearPort = (config: LinearMcpConfig): LinearPort => ({
  ingest: async () => {
    const client = new Client({ name: "integrated-task-manager", version: "0.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(config.url));
    await client.connect(transport);
    try {
      const result = await client.callTool({
        name: "list_issues",
        arguments: { query: "error stream triage" },
      });
      return extractIssues(result).map(mapIssue);
    } finally {
      await client.close();
    }
  },
});
