---
status: ready-for-human
type: HITL
slice: S15
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: First deliberate live write-back verification (throwaway Linear issue)
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — the only outward-facing, hard-to-reverse step (S05/S10), now transported via `claude -p` (ADR 0007).

## Problem

The build **never executed a live write-back** to real Linear (deliberately — write-back posts to the team's tracker). The `claude -p` write path (`addComment` / `setStatus` / `setAssignee` / `createIssue` / `closeIssue`, scoped to `mcp__claude_ai_Linear__save_comment` + `save_issue`) is unit-tested with a mock runner only. It must be validated live once, safely, before relying on it.

## What to do (human-run)

Against a **throwaway Linear issue in team ENG** (so nothing real is touched):

1. Create a throwaway ENG issue; note its UUID.
2. Live `addComment` once → confirm exactly one comment lands.
3. Confirm the app-side idempotency gate: drive a second app-level write for the same confirmed verdict → the `writeback` markers table must prevent a second post (the adapter itself is only transport).
4. Exercise `setStatus`, `setAssignee` (Owner mapping, S10), `createIssue` + `closeIssue` (Captured Tasks, S11) on the throwaway issue.
5. Run the full gated flow end-to-end: enrich → propose → **confirm** an `actionable` item whose Signal points at the throwaway issue → confirm the enrichment summary is posted as a Linear comment + status set, and that a re-confirm does not double-post.

## Acceptance criteria

- [ ] A live comment is posted exactly once for a confirmed `actionable` verdict.
- [ ] The `writeback` idempotency gate prevents a duplicate app-driven post (re-confirm / re-run).
- [ ] `setStatus` / `setAssignee` / `createIssue` / `closeIssue` work live against the throwaway issue.
- [ ] Only a Confirmed Verdict writes; proposed/override-without-confirm never posts.
- [ ] Findings (latency, any nondeterminism, prompt tweaks needed) recorded for follow-up.

## Notes

- Live `claude -p` write calls can be slow on first MCP warmup; bump `timeoutMs` if calling the wrapper directly (see also S13).
- Do this in a context where posting to ENG is acceptable; never point write-back at a real production issue during verification.

## Blocked by

None.
