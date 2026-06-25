---
status: ready-for-agent
type: AFK
slice: S10
blocked_by: [S5]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Owner assignment — maps to Linear assignee on write-back
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

Let the lead assign an **Owner** to an `actionable` Triage Item. Owner is a separate axis from Verdict — meaningful only when `actionable`, **assigned only by the lead** (never auto-applied by Claude), and changing it is **not** a re-triage. Owner maps to the Linear `assignee` on write-back. The advisory Delegation Suggestion is out of v1.

## Acceptance criteria

- [ ] Lead can set/change the Owner of an `actionable` item; Claude never auto-assigns.
- [ ] Owner maps to the Linear `assignee` on write-back.
- [ ] Changing the Owner does not reset or alter the Verdict (not a re-triage).

## Blocked by

- `issues/S05-writeback-on-confirm.md`

## User stories

19, 20
