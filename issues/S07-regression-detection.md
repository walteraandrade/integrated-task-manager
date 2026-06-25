---
status: ready-for-agent
type: AFK
slice: S7
blocked_by: [S6, S5]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Regression detection — recurrence reopens a dispatched Signal
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

Using the stateful Overlay's history across Passes, detect a **Regression**: a Signal previously dispatched (`false-positive` / `wontfix` / `stale`) that starts occurring again. On detection it **auto-reopens to `proposed`** with an `isRegression` flag, keeping the prior decision as history/context; **nothing is written to Linear until the human re-confirms**. This is likely the product's highest-value capability. Re-computed verdicts are flagged `changed` when the underlying data moved since the last Pass. Surfaced in the Digest "changed" block (S8).

## Acceptance criteria

- [ ] A dispatched Signal that recurs in a later Pass is flagged `isRegression` and reopened to `proposed`.
- [ ] The prior decision is retained as history; nothing is written to Linear until re-confirmed.
- [ ] Re-computed verdicts are flagged `changed` when underlying data moved since the last Pass.
- [ ] Unit tests on the Verdict Engine: regression detection across two Passes; the `changed` flag.

## Blocked by

- `issues/S06-pass-orchestrator-scheduler.md`
- `issues/S05-writeback-on-confirm.md`

## User stories

21, 22, 23
