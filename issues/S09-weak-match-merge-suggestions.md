---
status: ready-for-human
type: HITL
slice: S9
blocked_by: [S2]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Weak-match merge suggestions (err toward not-merging)
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

Extend the Signal Resolver with **weak matching** — a title/culprit/stacktrace heuristic that surfaces **merge *suggestions* only**, never an automatic merge; the lead confirms before two Signals collapse into one Triage Item. Principle: **err toward not-merging** — a missed merge is recoverable, a wrong merge hides a real bug (ADR 0002).

**HITL:** the heuristic itself (which signals, what thresholds) is a human design decision and must be agreed before build.

## Acceptance criteria

- [ ] The weak-match heuristic (signals + thresholds) is decided/documented with the human first.
- [ ] Weak-match candidates surface as suggestions in the UI; never auto-merged.
- [ ] Lead confirms a merge → the two Signals collapse into one Triage Item.
- [ ] Uncertain cases stay separate (bias to not-merging).
- [ ] Unit tests on the Signal Resolver: weak match yields a suggestion (no merge); confirmed merge collapses; err-toward-not-merging.

## Blocked by

- `issues/S02-signal-grouping-strong-match.md`

## User stories

4
