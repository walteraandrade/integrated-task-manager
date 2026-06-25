export type SentryIssueData = {
  readonly sentryIssueId: string;
  readonly title: string;
  readonly status: string | null;
  readonly category: string | null;
  readonly userCount: number | null;
  readonly events: number | null;
  readonly firstSeen: string | null;
  readonly lastSeen: string | null;
  readonly culprit: string | null;
};

export type SentryResource = {
  readonly fingerprint: string | null;
  readonly stacktrace: string | null;
};

export type SentryPort = {
  readonly getIssue: (sentryIssueId: string) => Promise<SentryIssueData>;
  readonly getResource: (sentryIssueId: string) => Promise<SentryResource>;
};
