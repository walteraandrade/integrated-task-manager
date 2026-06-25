import type { SentryIssueData, SentryResource } from "../sentry/port.ts";
import type { PostHogImpact } from "../posthog/port.ts";

export type RootCauseInput = {
  readonly issue: {
    readonly title: string | null;
    readonly identifier: string | null;
  };
  readonly sentry: {
    readonly data: SentryIssueData;
    readonly resource: SentryResource;
  };
  readonly posthog?: PostHogImpact;
  // S16: cancel an in-flight live analysis (`claude -p`) when the Pass is cancelled.
  readonly signal?: AbortSignal;
};

export type RootCauseSummary = {
  readonly rootCause: string;
  readonly analyzedBy: "claude" | "stub";
};

// The single home for the embedded agent's analysis capability. S06 (Pass)
// and S12 (chat) reuse this exact port. The real impl drives the embedded
// agent over the stacktrace + events; the stub returns a deterministic
// summary so dev + tests run with zero creds.
export type RootCauseAnalyzer = {
  readonly analyze: (input: RootCauseInput) => Promise<RootCauseSummary>;
};
