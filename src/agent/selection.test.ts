import { assertEquals } from "@std/assert";
import { loadConfig } from "../config.ts";
import { __setClaudeAvailable, useClaudeCli } from "./claude-cli.ts";
import { selectRootCauseAnalyzer } from "./index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { selectSentryPort } from "../sentry/index.ts";
import { selectPostHogPort } from "../posthog/index.ts";

const cfg = (itmAgent?: string) =>
  loadConfig({ get: (k) => (k === "ITM_AGENT" ? itmAgent : undefined) });

Deno.test("useClaudeCli: auto + claude available -> true", () => {
  __setClaudeAvailable(true);
  assertEquals(useClaudeCli(cfg()), true);
  __setClaudeAvailable(undefined);
});

Deno.test("useClaudeCli: claude unavailable -> false even in auto", () => {
  __setClaudeAvailable(false);
  assertEquals(useClaudeCli(cfg()), false);
  __setClaudeAvailable(undefined);
});

Deno.test("useClaudeCli: ITM_AGENT=stub forces false even when claude available", () => {
  __setClaudeAvailable(true);
  assertEquals(useClaudeCli(cfg("stub")), false);
  __setClaudeAvailable(undefined);
});

Deno.test("selection: stub mode selects fixture/stub adapters (no claude-cli)", async () => {
  __setClaudeAvailable(true); // even with claude present, stub forces fixtures
  const config = cfg("stub");
  // Fixture Linear port exposes recorder methods the claude-cli port does not.
  const linear = selectLinearPort(config) as { comments?: unknown };
  assertEquals(typeof linear.comments, "function");
  // Stub analyzer reports analyzedBy:"stub" on a minimal input.
  const summary = await selectRootCauseAnalyzer(config).analyze({
    issue: { title: "t", identifier: "ERR-1" },
    sentry: {
      data: {
        sentryIssueId: "1",
        title: "t",
        status: null,
        category: null,
        userCount: null,
        events: null,
        firstSeen: null,
        lastSeen: null,
        culprit: null,
      },
      resource: { fingerprint: null, stacktrace: null },
    },
  });
  assertEquals(summary.analyzedBy, "stub");
  __setClaudeAvailable(undefined);
});

Deno.test("selection: auto + claude available selects claude-cli adapters", () => {
  __setClaudeAvailable(true);
  const config = cfg();
  // claude-cli Linear port has NO fixture recorder methods.
  const linear = selectLinearPort(config) as { comments?: unknown };
  assertEquals(linear.comments, undefined);
  // Sentry/PostHog claude-cli ports expose the same port surface; assert they are
  // the claude variant by checking the fixture would have thrown for a fake id —
  // here we only assert selection returns a port object with the right methods.
  assertEquals(typeof selectSentryPort(config).getIssue, "function");
  assertEquals(typeof selectPostHogPort(config).lookupImpact, "function");
  __setClaudeAvailable(undefined);
});
