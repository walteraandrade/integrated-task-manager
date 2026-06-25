import { assertEquals } from "@std/assert";
import type { OverlayIssue } from "../overlay/store.ts";
import type { Signal } from "./resolver.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import { exceptionType, suggestMerges, type WeakMatchInput } from "./weak-match.ts";

const issue = (overrides: Partial<OverlayIssue> & { linearIssueId: string }): OverlayIssue => ({
  id: overrides.id ?? overrides.linearIssueId,
  identifier: null,
  title: null,
  priority: null,
  labels: [],
  status: null,
  sentryLink: null,
  sentryIssueId: null,
  signalId: null,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

const signal = (strongKey: string, title: string): Signal => ({
  strongKey,
  isTriageDebt: strongKey.startsWith("linear:"),
  state: null,
  issues: [issue({ linearIssueId: strongKey, title })],
});

const enrichment = (
  signalId: string,
  fields: { title?: string; culprit?: string | null; stack?: string | null },
): EnrichmentSummary => ({
  signalId,
  skipped: false,
  reason: null,
  sentry: {
    sentryIssueId: signalId,
    sentryLink: null,
    title: fields.title ?? "",
    status: null,
    category: null,
    userCount: null,
    events: null,
    firstSeen: null,
    lastSeen: null,
    culprit: fields.culprit ?? null,
    fingerprint: null,
  },
  stacktraceExcerpt: fields.stack ?? null,
  rootCause: null,
  rootCauseBy: null,
  posthog: null,
  enrichedAt: "2026-06-25T00:00:00.000Z",
});

const input = (s: Signal, e?: EnrichmentSummary | null): WeakMatchInput => ({
  signal: s,
  enrichment: e ?? null,
});

Deno.test("exceptionType parses the leading error class, lowercased", () => {
  assertEquals(exceptionType("TypeError: x is undefined"), "typeerror");
  assertEquals(exceptionType("PrismaClientKnownRequestError on save"), "prismaclientknownrequesterror");
  assertEquals(exceptionType("just a plain title"), null);
  assertEquals(exceptionType(null), null);
});

Deno.test("weak match yields a SUGGESTION (no merge): structural grouping is untouched", () => {
  const a = signal("linear:A", "TypeError cannot read property foo of undefined");
  const b = signal("linear:B", "TypeError cannot read property foo of undefined");
  const suggestions = suggestMerges([input(a), input(b)]);

  assertEquals(suggestions.length, 1);
  assertEquals(suggestions[0].signalKeys, ["linear:A", "linear:B"]);
  // suggestMerges returns suggestions only; the input Signals are unchanged.
  assertEquals(a.issues.length, 1);
  assertEquals(b.issues.length, 1);
});

Deno.test("err toward not-merging: different exception types are NEVER suggested", () => {
  const a = signal("linear:A", "TypeError cannot read property foo of undefined");
  const b = signal("linear:B", "RangeError cannot read property foo of undefined");
  assertEquals(suggestMerges([input(a), input(b)]).length, 0);
});

Deno.test("err toward not-merging: same exception but low title similarity and no culprit → no suggestion", () => {
  const a = signal("linear:A", "TypeError reading user profile avatar widget");
  const b = signal("linear:B", "TypeError saving billing invoice export job");
  assertEquals(suggestMerges([input(a), input(b)]).length, 0);
});

Deno.test("same exception + same culprit suggests even when titles differ", () => {
  const a = signal("sentry:1", "TypeError reading user profile avatar widget");
  const b = signal("sentry:2", "TypeError saving billing invoice export job");
  const ea = enrichment("sentry:1", { title: a.issues[0].title!, culprit: "app/handlers/run.ts" });
  const eb = enrichment("sentry:2", { title: b.issues[0].title!, culprit: "app/handlers/run.ts" });
  const suggestions = suggestMerges([input(a, ea), input(b, eb)]);
  assertEquals(suggestions.length, 1);
  assertEquals(suggestions[0].signalKeys, ["sentry:1", "sentry:2"]);
});

Deno.test("dedup: symmetric pair (a,b)==(b,a) — keys are sorted, no duplicate", () => {
  const a = signal("linear:Z", "TypeError cannot read property foo of undefined");
  const b = signal("linear:A", "TypeError cannot read property foo of undefined");
  const suggestions = suggestMerges([input(a), input(b)]);
  assertEquals(suggestions.length, 1);
  assertEquals(suggestions[0].signalKeys, ["linear:A", "linear:Z"]);
});

Deno.test("never suggests a Signal with itself", () => {
  const a = signal("linear:A", "TypeError cannot read property foo of undefined");
  assertEquals(suggestMerges([input(a), input(a)]).length, 0);
});

Deno.test("ids/numbers stripped before Jaccard so noisy-but-same titles still match", () => {
  const a = signal("linear:A", "TypeError at user 4821 in deadbeefcafe handler");
  const b = signal("linear:B", "TypeError at user 9930 in feedface1234 handler");
  const suggestions = suggestMerges([input(a), input(b)]);
  assertEquals(suggestions.length, 1);
});
