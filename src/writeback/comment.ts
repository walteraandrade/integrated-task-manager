import type { EnrichmentSummary } from "../enrichment/summary.ts";

// Renders the EnrichmentSummary (root cause + Sentry metrics) into the Linear
// comment the assigned dev inherits as context on a confirmed actionable verdict.
export const formatEnrichmentComment = (
  enrichment: EnrichmentSummary,
  rationale: string | null,
): string => {
  const lines: string[] = ["## Triage: actionable (confirmed)"];
  if (rationale) lines.push("", rationale);

  const s = enrichment.sentry;
  if (s) {
    lines.push("", "### Sentry");
    lines.push(`- Issue: ${s.title}`);
    if (s.userCount !== null) lines.push(`- Users affected: ${s.userCount}`);
    if (s.events !== null) lines.push(`- Events: ${s.events}`);
    if (s.lastSeen) lines.push(`- Last seen: ${s.lastSeen}`);
    if (s.culprit) lines.push(`- Culprit: ${s.culprit}`);
    if (s.sentryLink) lines.push(`- Link: ${s.sentryLink}`);
  }

  if (enrichment.rootCause) {
    lines.push("", "### Root cause", enrichment.rootCause);
  }

  return lines.join("\n");
};
