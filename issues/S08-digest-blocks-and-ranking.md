---
status: ready-for-agent
type: AFK
slice: S8
blocked_by: [S7]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Digest — three blocks ranked by impact × recency × SLA
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The Digest Builder assembles the scheduled output of a Pass as a **decision worklist, not a status dashboard** — three blocks: (1) needs your decision (`proposed` items + weak-merge suggestions), (2) changed since last Pass (new/escalated Signal, Regression), (3) going stale (items stuck in `proposed`, approaching Linear SLA; aging Captured Tasks arrive in S11). Ranked by **impact × recency × SLA**. Pure transform of the Pass result. Ranking weights start as defaults (tune HITL later).

## Acceptance criteria

- [ ] Digest renders three blocks: needs-decision, changed-since-last-Pass, going-stale.
- [ ] Items ranked by impact × recency × SLA (default weights).
- [ ] Going-stale includes items stuck in `proposed` and approaching Linear SLA.
- [ ] Unit tests on the Digest Builder: block routing + ranking order (pure, mocked PassResult).

## Blocked by

- `issues/S07-regression-detection.md`

## User stories

26, 27, 28, 29
