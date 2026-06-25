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

export type LinearPort = {
  readonly ingest: () => Promise<readonly RawLinearIssue[]>;
};
