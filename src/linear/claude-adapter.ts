import type {
  CreatedIssue,
  IssueDraft,
  LinearPort,
  RawLinearAttachment,
  RawLinearIssue,
} from "./port.ts";
import { findSentryRef } from "./sentry-link.ts";
import { claudeJson } from "../agent/claude-cli.ts";

// Linear via the Claude Code CLI (ADR 0007). Read path (ingest) lets claude do the
// list+per-issue-attachment assembly internally over the Linear MCP read tools and
// return a strict JSON array; the existing Sentry-link parser runs on the result.
// Write path scopes allowedTools to ONLY save_comment/save_issue. App-side
// idempotency (the `writeback` table) is unchanged — this is only the transport.

const TEAM = "ENG (Engenharia)";

const READ_TOOLS = [
  "mcp__claude_ai_Linear__list_issues",
  "mcp__claude_ai_Linear__get_issue",
  "mcp__claude_ai_Linear__list_teams",
  "mcp__claude_ai_Linear__list_issue_statuses",
  "mcp__claude_ai_Linear__get_attachment",
];

const WRITE_TOOLS = [
  "mcp__claude_ai_Linear__save_comment",
  "mcp__claude_ai_Linear__save_issue",
];

const INGEST_PROMPT = [
  `List the error-stream issues for the Linear team ${TEAM}.`,
  "For EACH issue, also fetch its attachments so any Sentry deep-link is captured.",
  "Return ONLY a strict JSON array (no prose, no code fences) where each element is:",
  '{"id":string,"identifier":string,"title":string,"priority":number|null,',
  '"labels":string[],"status":string|null,"createdAt":string,"updatedAt":string,',
  '"attachments":[{"title":string,"url":string}]}.',
  "createdAt/updatedAt are ISO-8601 strings. status is the workflow state name.",
  "If there are no issues, return [].",
].join(" ");

type RawIssueShape = {
  readonly id?: unknown;
  readonly identifier?: unknown;
  readonly title?: unknown;
  readonly priority?: unknown;
  readonly labels?: unknown;
  readonly status?: unknown;
  readonly state?: unknown;
  readonly createdAt?: unknown;
  readonly updatedAt?: unknown;
  readonly attachments?: unknown;
};

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

const labelName = (l: unknown): string =>
  typeof l === "string" ? l : str((l as { name?: unknown })?.name) ?? "";

const stateName = (raw: RawIssueShape): string | null =>
  str(raw.status) ?? str((raw.state as { name?: unknown })?.name) ?? null;

const toAttachment = (a: unknown): RawLinearAttachment | undefined => {
  const url = str((a as { url?: unknown })?.url);
  if (!url) return undefined;
  const r = a as { id?: unknown; title?: unknown; subtitle?: unknown; sourceType?: unknown };
  return {
    id: str(r.id),
    title: str(r.title),
    subtitle: str(r.subtitle),
    url,
    sourceType: str(r.sourceType),
  };
};

const mapIssue = (raw: RawIssueShape): RawLinearIssue | null => {
  const id = str(raw.id);
  const identifier = str(raw.identifier);
  if (!id || !identifier) return null;
  const attachments = (Array.isArray(raw.attachments) ? raw.attachments : [])
    .map(toAttachment)
    .filter((a): a is RawLinearAttachment => a !== undefined);
  const ref = findSentryRef(attachments);
  const now = new Date().toISOString();
  return {
    id,
    identifier,
    title: str(raw.title) ?? "",
    priority: typeof raw.priority === "number" ? raw.priority : null,
    labels: (Array.isArray(raw.labels) ? raw.labels : []).map(labelName).filter((n) => n.length > 0),
    status: stateName(raw),
    createdAt: str(raw.createdAt) ?? now,
    updatedAt: str(raw.updatedAt) ?? now,
    attachments,
    sentryLink: ref?.sentryLink,
    sentryIssueId: ref?.sentryIssueId,
  };
};

export const mapIngestResult = (result: unknown): readonly RawLinearIssue[] => {
  if (!Array.isArray(result)) return [];
  return result.map(mapIssue).filter((i): i is RawLinearIssue => i !== null);
};

const commentPrompt = (issueId: string, body: string): string =>
  [
    `Add a comment to the Linear issue with EXACT id "${issueId}".`,
    "The comment body is delimited by <body></body> below; post it verbatim.",
    "Return ONLY strict JSON: {\"commentId\":string}.",
    "<body>",
    body,
    "</body>",
  ].join("\n");

const statusPrompt = (issueId: string, status: string): string =>
  [
    `Set the workflow state of the Linear issue with EXACT id "${issueId}" to "${status}".`,
    "Return ONLY strict JSON: {\"ok\":true}.",
  ].join("\n");

const assigneePrompt = (issueId: string, assignee: string | null): string =>
  assignee === null
    ? `Clear the assignee of the Linear issue with EXACT id "${issueId}". Return ONLY strict JSON: {"ok":true}.`
    : [
      `Set the assignee of the Linear issue with EXACT id "${issueId}" to "${assignee}".`,
      "Return ONLY strict JSON: {\"ok\":true}.",
    ].join("\n");

const createPrompt = (draft: IssueDraft): string =>
  [
    `Create a Linear issue in team ${TEAM} with this title and description.`,
    "Return ONLY strict JSON: {\"issueId\":string,\"identifier\":string}.",
    `Title: ${draft.title}`,
    "Description:",
    draft.body,
  ].join("\n");

// The state a Captured Task is closed into — mirrors the MCP adapter's CLOSED_STATUS.
export const CLOSED_STATUS = "Done";

const closePrompt = (issueId: string): string =>
  `Set the workflow state of the Linear issue with EXACT id "${issueId}" to "${CLOSED_STATUS}". Return ONLY strict JSON: {"ok":true}.`;

const commentId = (result: unknown): string => {
  const id = (result as { commentId?: unknown; id?: unknown })?.commentId ??
    (result as { id?: unknown })?.id;
  return typeof id === "string" ? id : "";
};

const createdIssue = (result: unknown): CreatedIssue => {
  const r = result as { issueId?: unknown; id?: unknown; identifier?: unknown };
  const issueId = str(r.issueId) ?? str(r.id) ?? "";
  return { issueId, identifier: str(r.identifier) ?? issueId };
};

// The CLI call signature, injectable so tests can assert prompt + allowedTools
// construction and receipt parsing WITHOUT spawning `claude` (and without ever
// executing a live write-back). Defaults to the real wrapper.
export type ClaudeRunner = (
  prompt: string,
  options: { allowedTools?: readonly string[] },
) => Promise<unknown>;

export const createClaudeLinearPort = (run: ClaudeRunner = claudeJson): LinearPort => ({
  ingest: async () => {
    const result = await run(INGEST_PROMPT, { allowedTools: READ_TOOLS });
    return mapIngestResult(result);
  },
  addComment: async (issueId, body) => {
    const result = await run(commentPrompt(issueId, body), { allowedTools: WRITE_TOOLS });
    return { commentId: commentId(result) };
  },
  setStatus: async (issueId, status) => {
    await run(statusPrompt(issueId, status), { allowedTools: WRITE_TOOLS });
  },
  setAssignee: async (issueId, assignee) => {
    await run(assigneePrompt(issueId, assignee), { allowedTools: WRITE_TOOLS });
  },
  createIssue: async (draft) => {
    const result = await run(createPrompt(draft), { allowedTools: WRITE_TOOLS });
    return createdIssue(result);
  },
  closeIssue: async (issueId) => {
    await run(closePrompt(issueId), { allowedTools: WRITE_TOOLS });
  },
});
