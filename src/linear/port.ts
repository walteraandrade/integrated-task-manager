export type RawLinearAttachment = {
  readonly id?: string;
  readonly title?: string;
  readonly subtitle?: string;
  readonly url: string;
  readonly sourceType?: string;
};

export type RawLinearIssue = {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly priority: number | null;
  readonly labels: readonly string[];
  readonly status: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly attachments: readonly RawLinearAttachment[];
  readonly sentryLink?: string;
  readonly sentryIssueId?: string;
};

// The single outward-facing, hard-to-reverse boundary. `ingest` is read-only
// (S01). `addComment` / `setStatus` are the write path S05 drives ONLY on a
// Confirmed actionable Verdict — wrapping the Linear MCP write tools. Keeping
// them on the same port lets dev/tests swap in a recording fixture so nothing
// real is written.
export type LinearPort = {
  readonly ingest: () => Promise<readonly RawLinearIssue[]>;
  readonly addComment: (issueId: string, body: string) => Promise<{ readonly commentId: string }>;
  readonly setStatus: (issueId: string, status: string) => Promise<void>;
};
