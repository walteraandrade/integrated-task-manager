export type PostHogImpact = {
  readonly occurrences: number | null;
  readonly users: number | null;
  readonly sessions: number | null;
  readonly firstSeen: string | null;
  readonly lastSeen: string | null;
};

// Heuristic correlation only — there is no join key from Linear to PostHog
// (ADR 0001). The lookup may legitimately return undefined; callers MUST
// tolerate absence.
export type PostHogCorrelationHints = {
  readonly sentryIssueId?: string;
  readonly title?: string | null;
  readonly culprit?: string | null;
};

export type PostHogPort = {
  readonly lookupImpact: (hints: PostHogCorrelationHints) => Promise<PostHogImpact | undefined>;
};
