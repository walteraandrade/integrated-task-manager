---
status: done
type: AFK
slice: S17
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Harden the live `claude -p` write path (parser tolerance + tool scope) — found by S15
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — robustness of the only
outward-facing boundary (S05/S10/S11), transported via `claude -p` (ADR 0007).

## Problem (found by the S15 live write-back verification)

Running the S15 verification live against a throwaway ENG issue surfaced two
defects in the write transport that the mock-runner unit tests could not catch:

1. **Result parser too strict.** `claude -p` is asked for bare strict JSON but
   nondeterministically prefaces it with prose and/or a ```json fence (observed:
   `setAssignee` returned `Assignee de ENG-216 definido como Walter.\n\n```json\n{"ok":true}```).
   `extractResultJson` only stripped a fence anchored at the very start, so a
   prose preamble made it throw — **even though the Linear write had succeeded**.
   Because write-back runs `addComment → setStatus → setAssignee` in sequence, this
   threw on the last step *after* the comment + status had already posted: a
   partial write plus a surfaced error.

2. **Write path under-scoped.** `WRITE_TOOLS` granted only
   `save_comment`/`save_issue`. Under headless `--permission-mode default`, an
   ungranted tool triggers an unanswerable permission prompt and the call returns
   prose instead of JSON. `createIssue` (S11) needs to resolve the team and
   stalled on `list_teams`/`get_team`.

## What was built

- **Tolerant extractor** (`src/agent/claude-cli.ts`): `extractJsonText` recovers
  the JSON payload from a fenced block anywhere in the result, else the first
  balanced `{...}`/`[...]` slice; falls back to a clear error only when no JSON is
  present. Unit tests for prose-before-fence and prose-before-bare-object.
- **Scoped read resolvers** (`src/linear/claude-adapter.ts`): `WRITE_TOOLS` now
  also grants the read-only name→id resolvers `list_teams`,
  `list_issue_statuses`, `list_users`, `get_user`. The only *mutating* tools
  remain `save_comment`/`save_issue`.

## Acceptance criteria

- [x] A `claude -p` result with prose before a ```json fence parses to the JSON.
- [x] `createIssue` no longer stalls on team resolution under headless mode.
- [x] All five live writes pass through the app path (addComment/setStatus/setAssignee/createIssue/closeIssue).
- [x] Only `save_comment`/`save_issue` can mutate; the added tools are read-only.
- [x] Existing tests stay green; parser tolerance covered by new tests.

## Notes

- Verified live 2026-06-25 against throwaway ENG-216/ENG-217 (both Canceled
  after). See `docs/runbooks/S15-live-writeback-verification.md` for the run log,
  latencies (~11–17s per MCP write), and the finding that the Linear MCP returns
  the **identifier** (not the UUID) as `id` (the S14 root cause).
