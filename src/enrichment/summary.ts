export type SentryMetrics = {
  readonly sentryIssueId: string;
  readonly sentryLink: string | null;
  readonly title: string;
  readonly status: string | null;
  readonly category: string | null;
  readonly userCount: number | null;
  readonly events: number | null;
  readonly firstSeen: string | null;
  readonly lastSeen: string | null;
  readonly culprit: string | null;
  readonly fingerprint: string | null;
};

export type PostHogImpactSummary = {
  readonly occurrences: number | null;
  readonly users: number | null;
  readonly sessions: number | null;
  readonly firstSeen: string | null;
  readonly lastSeen: string | null;
};

// The result of Enrichment, stored on the Overlay per Signal. `skipped` marks
// triage-debt Signals (linear:<id> key, no Sentry ref) that have nothing to
// deep-link — recorded so the UI can explain the absence rather than crash.
export type EnrichmentSummary = {
  readonly signalId: string;
  readonly skipped: boolean;
  readonly reason: string | null;
  readonly sentry: SentryMetrics | null;
  readonly stacktraceExcerpt: string | null;
  readonly rootCause: string | null;
  readonly rootCauseBy: "claude" | "stub" | null;
  readonly posthog: PostHogImpactSummary | null;
  readonly enrichedAt: string;
};
