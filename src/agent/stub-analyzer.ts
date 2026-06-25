import type { RootCauseAnalyzer, RootCauseInput, RootCauseSummary } from "./analyzer.ts";

const firstStackFrame = (stacktrace: string | null): string | null => {
  if (!stacktrace) return null;
  const line = stacktrace.split("\n").map((l) => l.trim()).find((l) => l.startsWith("at "));
  return line ?? null;
};

const template = (input: RootCauseInput): string => {
  const { sentry } = input;
  const frame = firstStackFrame(sentry.resource.stacktrace);
  const parts: string[] = [];
  parts.push(
    `Deterministic analysis (no Anthropic API key — stub). Sentry reports "${sentry.data.title}"` +
      ` with ${sentry.data.events ?? "?"} events affecting ${sentry.data.userCount ?? "?"} users,` +
      ` last seen ${sentry.data.lastSeen ?? "unknown"}.`,
  );
  if (sentry.data.culprit) parts.push(`Culprit: ${sentry.data.culprit}.`);
  if (frame) parts.push(`Top frame: ${frame}.`);
  if (sentry.resource.fingerprint) {
    parts.push(`Fingerprint: ${sentry.resource.fingerprint}.`);
  }
  parts.push(
    "Likely root cause follows from the stacktrace above; confirm against the code before deciding a Verdict.",
  );
  return parts.join(" ");
};

export const createStubAnalyzer = (): RootCauseAnalyzer => ({
  analyze: (input): Promise<RootCauseSummary> =>
    Promise.resolve({ rootCause: template(input), analyzedBy: "stub" }),
});
