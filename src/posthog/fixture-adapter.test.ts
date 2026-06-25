import { assert, assertEquals } from "@std/assert";
import { createFixturePostHogPort } from "./fixture-adapter.ts";

Deno.test("fixture PostHog port returns impact for a correlatable sentry id", async () => {
  const port = createFixturePostHogPort();
  const impact = await port.lookupImpact({ sentryIssueId: "4501112223" });

  assert(impact !== undefined);
  assertEquals(typeof impact!.occurrences, "number");
  assertEquals(typeof impact!.users, "number");
  assertEquals(typeof impact!.sessions, "number");
});

Deno.test("fixture PostHog port returns undefined when no correlation exists", async () => {
  const port = createFixturePostHogPort();
  const noKey = await port.lookupImpact({ title: "anything" });
  assertEquals(noKey, undefined);

  const unmapped = await port.lookupImpact({ sentryIssueId: "4509876543" });
  assertEquals(unmapped, undefined);
});
