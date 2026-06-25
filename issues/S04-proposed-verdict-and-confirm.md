---
status: ready-for-agent
type: AFK
slice: S4
blocked_by: [S3]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Proposed Verdict + confirmation (no write-back yet)
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The Verdict Engine computes a **Proposed Verdict** for a Triage Item from its enrichment + Overlay history, with **no side effects**. Starter taxonomy is generic and refined with use: `actionable`, `false-positive`, `stale`, `monitor`, `wontfix`, `needs-info` (default values; tune later). The UI shows the proposed verdict and the lead **confirms** — single or batch. A Confirmed Verdict is recorded on the Overlay, but **nothing is written back to Linear yet** (that is S5). "Duplicate" is never a manual verdict — it is expressed structurally by the Signal model.

## Acceptance criteria

- [ ] Proposed Verdict computed per Triage Item from enrichment + history; recorded as `proposed` with no side effects.
- [ ] UI shows the proposed verdict; lead can confirm one item or batch-confirm.
- [ ] Confirming records a Confirmed Verdict on the Overlay; still no external write.
- [ ] Unit tests on the Verdict Engine: proposed verdict from given enrichment/history; assert no side effects.
- [ ] No manual "duplicate" verdict exists.

## Blocked by

- `issues/S03-enrichment.md`

## User stories

12, 13, 14, 15, 17
