import type { RootCauseAnalyzer } from "../agent/analyzer.ts";
import type { SentryPort } from "../sentry/port.ts";
import type { PostHogPort } from "../posthog/port.ts";
import type { TriageItem } from "../signal/store.ts";
import type { EnrichmentSummary, PostHogImpactSummary, SentryMetrics } from "./summary.ts";

export type EnrichmentPorts = {
  readonly sentry: SentryPort;
  readonly posthog: PostHogPort;
  readonly analyzer: RootCauseAnalyzer;
};

const SENTRY_PREFIX = "sentry:";

const now = (): string => new Date().toISOString();

// A Signal's identity is its strong_key. The canonical Sentry ref is the
// `sentry:<id>` key; a triage-debt Signal (`linear:<id>` key) has no Sentry
// link to follow.
const sentryIdFromStrongKey = (strongKey: string): string | undefined =>
  strongKey.startsWith(SENTRY_PREFIX) ? strongKey.slice(SENTRY_PREFIX.length) : undefined;

const sentryLinkOf = (item: TriageItem): string | null =>
  item.issues.find((i) => i.sentryLink !== null)?.sentryLink ?? null;

const issueContext = (item: TriageItem): { title: string | null; identifier: string | null } => {
  const lead = item.issues[0];
  return { title: lead?.title ?? null, identifier: lead?.identifier ?? null };
};

const STACKTRACE_LINES = 25;

const excerpt = (stacktrace: string | null): string | null => {
  if (!stacktrace) return null;
  const lines = stacktrace.split("\n");
  return lines.length <= STACKTRACE_LINES
    ? stacktrace
    : lines.slice(0, STACKTRACE_LINES).join("\n") + "\n…";
};

const skipped = (item: TriageItem, reason: string): EnrichmentSummary => ({
  signalId: item.signalId,
  skipped: true,
  reason,
  sentry: null,
  stacktraceExcerpt: null,
  rootCause: null,
  rootCauseBy: null,
  posthog: null,
  enrichedAt: now(),
});

// S16: the metrics that decide whether a Signal's underlying data moved since
// its last enrichment (events count, recency, fingerprint). Mirrors the Verdict
// Engine's snapshot — kept local to avoid a cross-module cycle.
const snapshotUnchanged = (
  prior: EnrichmentSummary | undefined,
  data: { events: number | null; lastSeen: string | null },
  fingerprint: string | null,
): boolean =>
  !!prior &&
  !prior.skipped &&
  prior.sentry !== null &&
  prior.sentry.events === data.events &&
  prior.sentry.lastSeen === data.lastSeen &&
  prior.sentry.fingerprint === fingerprint;

export const enrich = async (
  item: TriageItem,
  ports: EnrichmentPorts,
  prior?: EnrichmentSummary,
  signal?: AbortSignal,
): Promise<EnrichmentSummary> => {
  const sentryIssueId = sentryIdFromStrongKey(item.strongKey);
  if (!sentryIssueId) {
    return skipped(item, "Triage-debt Signal: no Sentry deep-link to follow.");
  }

  const [data, resource] = await Promise.all([
    ports.sentry.getIssue(sentryIssueId),
    ports.sentry.getResource(sentryIssueId),
  ]);

  // Skip-unchanged: if the metrics snapshot has not moved since the last
  // enrichment, reuse the stored summary verbatim — no `analyze` (claude -p)
  // call. The summary (incl. its snapshot) is identical, so verdict/regression
  // semantics are unchanged; only `enrichedAt` would differ, so keep the old one.
  if (snapshotUnchanged(prior, data, resource.fingerprint)) return prior!;

  const sentry: SentryMetrics = {
    sentryIssueId,
    sentryLink: sentryLinkOf(item),
    title: data.title,
    status: data.status,
    category: data.category,
    userCount: data.userCount,
    events: data.events,
    firstSeen: data.firstSeen,
    lastSeen: data.lastSeen,
    culprit: data.culprit,
    fingerprint: resource.fingerprint,
  };

  // PostHog is best-effort: correlation is heuristic (no join key). Absence is
  // tolerated and never fails enrichment.
  let posthog: PostHogImpactSummary | null = null;
  try {
    const impact = await ports.posthog.lookupImpact({
      sentryIssueId,
      title: data.title,
      culprit: data.culprit,
    });
    posthog = impact
      ? {
        occurrences: impact.occurrences,
        users: impact.users,
        sessions: impact.sessions,
        firstSeen: impact.firstSeen,
        lastSeen: impact.lastSeen,
      }
      : null;
  } catch {
    posthog = null;
  }

  const analysis = await ports.analyzer.analyze({
    issue: issueContext(item),
    sentry: { data, resource },
    posthog: posthog ?? undefined,
    signal,
  });

  return {
    signalId: item.signalId,
    skipped: false,
    reason: null,
    sentry,
    stacktraceExcerpt: excerpt(resource.stacktrace),
    rootCause: analysis.rootCause,
    rootCauseBy: analysis.analyzedBy,
    posthog,
    enrichedAt: now(),
  };
};
