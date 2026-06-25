import { assert, assertEquals } from "@std/assert";
import { createFixtureSentryPort } from "./fixture-adapter.ts";

Deno.test("fixture Sentry port returns the search_issues shape", async () => {
  const port = createFixtureSentryPort();
  const issue = await port.getIssue("4509876543");

  assertEquals(issue.sentryIssueId, "4509876543");
  assert(issue.title.length > 0);
  assertEquals(typeof issue.userCount, "number");
  assertEquals(typeof issue.events, "number");
  assert(issue.firstSeen !== null);
  assert(issue.lastSeen !== null);
  assert(issue.culprit !== null);
});

Deno.test("fixture Sentry port returns fingerprint + stacktrace", async () => {
  const port = createFixtureSentryPort();
  const resource = await port.getResource("4509876543");

  assert(resource.fingerprint !== null);
  assert(resource.stacktrace !== null);
  assert(resource.stacktrace!.includes("at "));
});

Deno.test("fixture Sentry port covers both fixture issue ids", async () => {
  const port = createFixtureSentryPort();
  const a = await port.getIssue("4509876543");
  const b = await port.getIssue("4501112223");
  assertEquals(a.sentryIssueId, "4509876543");
  assertEquals(b.sentryIssueId, "4501112223");
});

Deno.test("fixture Sentry port throws for an unknown issue id", async () => {
  const port = createFixtureSentryPort();
  let threw = false;
  try {
    await port.getIssue("000000");
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});
