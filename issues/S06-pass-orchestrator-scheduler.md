---
status: ready-for-agent
type: AFK
slice: S6
blocked_by: [S4]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Pass orchestrator + catch-up-on-launch scheduler
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

A `runPass()` that sequences ingest → resolve → enrich → propose → change-detection and persists a **Pass** record. The scheduler is **catch-up-on-launch** (ADR 0006): on boot, if the `last_pass` watermark is stale (> N hours, config default), run a Pass; plus an on-demand trigger from the UI. We deliberately do **not** use `Deno.cron` — the machine is frequently off, so any in-process wall-clock cron would silently miss runs. The watermark advances only on a successful Pass.

## Acceptance criteria

- [ ] `runPass()` runs ingest→resolve→enrich→propose, writes a Pass record, and updates `last_pass` on success.
- [ ] On launch, a stale watermark triggers a catch-up Pass; a fresh watermark does not.
- [ ] An on-demand "Run Pass" trigger is available in the UI.
- [ ] A Pass is idempotent; the watermark only advances on success.

## Blocked by

- `issues/S04-proposed-verdict-and-confirm.md`

## User stories

24, 25
