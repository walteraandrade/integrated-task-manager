---
status: ready-for-agent
type: AFK
slice: S5
blocked_by: [S4]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Write-back to Linear on a Confirmed actionable Verdict
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

On a **Confirmed `actionable` Verdict**, Write-back posts the Enrichment summary as a **Linear comment** (so the assigned dev inherits the context) and sets the issue status. **Only a Confirmed Verdict triggers write-back** — proposed verdicts never touch Linear. Write-back is the only outward-facing, hard-to-reverse step; the proposed→confirmed gate (S4) is its safety. Owner→assignee mapping is added in S10.

## Acceptance criteria

- [ ] Confirming an `actionable` verdict posts the enrichment summary as a Linear comment via MCP.
- [ ] Status is written back to the corresponding Linear Issue(s) of the Signal.
- [ ] Only Confirmed Verdicts write; proposed verdicts never reach Linear.
- [ ] Write-back is idempotent / guarded against double-posting.

## Blocked by

- `issues/S04-proposed-verdict-and-confirm.md`

## User stories

16, 18
