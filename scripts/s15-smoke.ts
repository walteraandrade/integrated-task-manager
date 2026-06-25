// S15 — live write-back transport smoke (HITL).
//
// Exercises the `claude -p` Linear WRITE path directly against ONE throwaway
// ENG issue, isolating the transport (addComment/setStatus/setAssignee/
// createIssue/closeIssue) from enrichment/Sentry. The app-side idempotency gate
// (`writeback` markers) is NOT exercised here — that's the full-flow part of the
// runbook (docs/runbooks/S15-live-writeback-verification.md).
//
// Usage (against a throwaway ENG issue you created):
//   ITM_CLAUDE_TIMEOUT_MS=600000 \
//   deno run --allow-run=claude --allow-env --allow-read --allow-net \
//     scripts/s15-smoke.ts --issue <UUID> [--assignee "<name-or-email>"] [--no-create]
//
// Each write is announced before it fires so a hang is attributable. Nothing
// real is touched as long as --issue is a throwaway issue.

import { createClaudeLinearPort } from "../src/linear/claude-adapter.ts";

const arg = (flag: string): string | undefined => {
  const i = Deno.args.indexOf(flag);
  return i >= 0 ? Deno.args[i + 1] : undefined;
};
const has = (flag: string): boolean => Deno.args.includes(flag);

const issueId = arg("--issue");
if (!issueId) {
  console.error("missing --issue <UUID> (a throwaway ENG issue's UUID)");
  Deno.exit(1);
}
const assignee = arg("--assignee") ?? null;

const port = createClaudeLinearPort();
const step = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
  const t0 = performance.now();
  console.info(`→ ${label} ...`);
  const out = await run();
  console.info(`✓ ${label} (${Math.round(performance.now() - t0)}ms)`, out ?? "");
  return out;
};

console.info(`S15 smoke against throwaway issue ${issueId}\n`);

await step("addComment (expect exactly ONE comment to land)", () =>
  port.addComment(issueId, `S15 verification — automated write-back smoke. Safe to delete.`));

await step('setStatus -> "Todo" (ACTIONABLE_STATUS)', () => port.setStatus(issueId, "Todo"));

await step(`setAssignee -> ${assignee ?? "(clear)"}`, () => port.setAssignee(issueId, assignee));

if (!has("--no-create")) {
  const created = await step("createIssue (throwaway, S11 path)", () =>
    port.createIssue({
      title: "S15 throwaway — created by smoke",
      body: "Created by the S15 write-back verification. Safe to delete.",
    }));
  await step(`closeIssue -> "Done" (the just-created ${created.identifier})`, () =>
    port.closeIssue(created.issueId));
}

console.info("\nDone. Verify in Linear: one comment on the throwaway issue, status Todo,");
console.info("assignee set, and the created issue closed. Record latencies + any nondeterminism.");
