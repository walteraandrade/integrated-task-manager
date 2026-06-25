---
status: ready-for-agent
type: AFK
slice: S11
blocked_by: [S1, S8]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Captured Tasks — the manual request stream
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The request stream. The lead **captures an external request manually** (typed or by telling Claude) — there is no chat integration (ADR 0004); Claude's help is in **drafting the resulting Linear Issue**. A trivial Captured Task is created and closed at once; a larger one graduates into several Linear Issues. Captured Tasks carry **no Signal and no Verdict** — only staleness/attention on their Overlay (e.g. "registered N days ago, untouched"), which nags the lead. The Digest "going-stale" block surfaces aging Captured Tasks.

## Acceptance criteria

- [ ] Lead captures a request manually; Claude drafts the resulting Linear Issue.
- [ ] Trivial task = created and closed at once; larger = graduates into several Linear Issues.
- [ ] Captured Task Overlay tracks staleness with no Verdict and no Signal.
- [ ] The going-stale Digest block surfaces aging Captured Tasks.

## Blocked by

- `issues/S01-ingest-linear-to-digest.md`
- `issues/S08-digest-blocks-and-ranking.md`

## User stories

30, 31, 32, 33, 34, 35
