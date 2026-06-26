export type OverlayIssue = {
  id: string;
  identifier: string | null;
  title: string | null;
  priority: number | null;
  sentryLink: string | null;
  sentryIssueId: string | null;
  status: string | null;
  signalId: string | null;
};

export type SentryMetrics = {
  sentryIssueId: string;
  sentryLink: string | null;
  title: string;
  status: string | null;
  category: string | null;
  userCount: number | null;
  events: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  culprit: string | null;
  fingerprint: string | null;
};

export type PostHogImpactSummary = {
  occurrences: number | null;
  users: number | null;
  sessions: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
};

export type EnrichmentSummary = {
  signalId: string;
  skipped: boolean;
  reason: string | null;
  sentry: SentryMetrics | null;
  stacktraceExcerpt: string | null;
  rootCause: string | null;
  rootCauseBy: "claude" | "stub" | null;
  posthog: PostHogImpactSummary | null;
  enrichedAt: string;
};

export type VerdictState = {
  verdict: string;
  status: "proposed" | "confirmed";
  proposedAt: string;
  confirmedAt: string | null;
  rationale: string | null;
};

export type WriteBackMarker = {
  signalId: string;
  linearIssueId: string;
  verdict: string;
  contentHash: string;
  commentId: string | null;
  statusWritten: string | null;
  writtenBackAt: string;
};

export type TriageItem = {
  signalId: string;
  strongKey: string;
  isTriageDebt: boolean;
  state: string | null;
  owner: string | null;
  issues: OverlayIssue[];
  enrichment: EnrichmentSummary | null;
  verdict: VerdictState | null;
  writeBack: WriteBackMarker[];
};

export type PassRecord = {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: "success" | "failed";
  counts: { signals: number; enriched: number; proposed: number; changes: number };
  summary: string | null;
  error: string | null;
};

export type DigestEntry = {
  signalId: string;
  strongKey: string;
  reason: string;
  detail: string;
  isRegression: boolean;
  score: number;
};

export type DigestBlock = {
  key: "needs-decision" | "changed" | "going-stale";
  title: string;
  entries: DigestEntry[];
};

export type Digest = {
  blocks: DigestBlock[];
  generatedAt: string;
  decisionCount: number;
};

export type JobStatus = {
  state: "idle" | "running" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
};

export type Jobs = { ingest: JobStatus; pass: JobStatus };

export type DigestResponse = {
  digest: Digest;
  triageItems: TriageItem[];
  lastPass: PassRecord | null;
  jobs: Jobs;
};

export type CaptureScope = "trivial" | "larger";

export type CapturedTask = {
  id: string;
  captureId: string;
  linearIssueId: string;
  identifier: string | null;
  title: string;
  body: string | null;
  status: "open" | "closed";
  requestText: string;
  draftedBy: "claude" | "stub";
  createdAt: string;
  lastTouchedAt: string;
  closedAt: string | null;
};

export type CaptureResult = {
  captureId: string;
  scope: CaptureScope;
  draftedBy: "claude" | "stub";
  tasks: CapturedTask[];
};

export type CapturedTasksResponse = { capturedTasks: CapturedTask[] };

export type TriggerResult = { status: string; job: JobStatus };
