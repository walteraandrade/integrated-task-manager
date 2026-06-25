import type {
  CreatedIssue,
  IssueDraft,
  LinearPort,
  RawLinearAttachment,
  RawLinearIssue,
} from "./port.ts";
import { findSentryRef } from "./sentry-link.ts";

type FixtureIssue = Omit<RawLinearIssue, "sentryLink" | "sentryIssueId" | "attachments"> & {
  readonly attachments: readonly RawLinearAttachment[];
};

const fixtureUrl = new URL("./fixtures/error-stream.json", import.meta.url);

const enrich = (issue: FixtureIssue): RawLinearIssue => {
  const ref = findSentryRef(issue.attachments);
  return { ...issue, sentryLink: ref?.sentryLink, sentryIssueId: ref?.sentryIssueId };
};

export type RecordedComment = { readonly issueId: string; readonly body: string };
export type RecordedStatus = { readonly issueId: string; readonly status: string };
export type RecordedAssignee = { readonly issueId: string; readonly assignee: string | null };
export type RecordedCreate = IssueDraft & CreatedIssue;

// The fixture port additionally exposes its recorded write calls so dev + tests
// can assert what WOULD be written to Linear without touching live data. This is
// the default when no Linear MCP creds are configured.
export type FixtureLinearPort = LinearPort & {
  readonly comments: () => readonly RecordedComment[];
  readonly statuses: () => readonly RecordedStatus[];
  readonly assignees: () => readonly RecordedAssignee[];
  readonly creates: () => readonly RecordedCreate[];
  readonly closes: () => readonly string[];
  readonly reset: () => void;
};

export const createFixtureLinearPort = (): FixtureLinearPort => {
  const comments: RecordedComment[] = [];
  const statuses: RecordedStatus[] = [];
  const assignees: RecordedAssignee[] = [];
  const creates: RecordedCreate[] = [];
  const closes: string[] = [];
  let counter = 0;
  let created = 0;

  return {
    ingest: async () => {
      const text = await Deno.readTextFile(fixtureUrl);
      const issues = JSON.parse(text) as readonly FixtureIssue[];
      return issues.map(enrich);
    },
    addComment: (issueId, body) => {
      counter += 1;
      comments.push({ issueId, body });
      return Promise.resolve({ commentId: `fixture-comment-${counter}` });
    },
    setStatus: (issueId, status) => {
      statuses.push({ issueId, status });
      return Promise.resolve();
    },
    setAssignee: (issueId, assignee) => {
      assignees.push({ issueId, assignee });
      return Promise.resolve();
    },
    createIssue: (draft) => {
      created += 1;
      const result: CreatedIssue = {
        issueId: `fixture-issue-${created}`,
        identifier: `CAP-${created}`,
      };
      creates.push({ ...draft, ...result });
      return Promise.resolve(result);
    },
    closeIssue: (issueId) => {
      closes.push(issueId);
      return Promise.resolve();
    },
    comments: () => comments,
    statuses: () => statuses,
    assignees: () => assignees,
    creates: () => creates,
    closes: () => closes,
    reset: () => {
      comments.length = 0;
      statuses.length = 0;
      assignees.length = 0;
      creates.length = 0;
      closes.length = 0;
    },
  };
};
