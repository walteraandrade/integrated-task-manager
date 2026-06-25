import { assertEquals } from "@std/assert";
import { findSentryRef, parseSentryLink } from "./sentry-link.ts";

Deno.test("parseSentryLink extracts the Sentry issue id from a valid link", () => {
  const ref = parseSentryLink("https://smarthow.sentry.io/issues/4509876543/");
  assertEquals(ref, {
    sentryLink: "https://smarthow.sentry.io/issues/4509876543/",
    sentryIssueId: "4509876543",
  });
});

Deno.test("parseSentryLink handles deep links with trailing path segments", () => {
  const ref = parseSentryLink(
    "https://smarthow.sentry.io/issues/4509876543/events/latest/",
  );
  assertEquals(ref?.sentryIssueId, "4509876543");
});

Deno.test("parseSentryLink tolerates a missing link", () => {
  assertEquals(parseSentryLink(undefined), undefined);
});

Deno.test("parseSentryLink tolerates a malformed link", () => {
  assertEquals(parseSentryLink("not a url"), undefined);
});

Deno.test("parseSentryLink ignores non-Sentry hosts", () => {
  assertEquals(parseSentryLink("https://us.posthog.com/project/1/insights/x"), undefined);
});

Deno.test("findSentryRef picks the first Sentry attachment, skipping others", () => {
  const ref = findSentryRef([
    { url: "https://us.posthog.com/project/1/insights/x" },
    { url: "https://smarthow.sentry.io/issues/777/" },
  ]);
  assertEquals(ref?.sentryIssueId, "777");
});

Deno.test("findSentryRef returns undefined when no attachment is a Sentry link", () => {
  assertEquals(findSentryRef([{ url: "https://example.com" }]), undefined);
});
