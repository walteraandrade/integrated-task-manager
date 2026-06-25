---
status: ready-for-agent
type: AFK
slice: S0
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Walking skeleton — Deno single process + node:sqlite + SPA
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The architectural skeleton from ADR 0006: one long-running Deno 2 process that opens a `node:sqlite` database (with a migration runner that creates the baseline Overlay schema and a `meta` table holding a nullable `last_pass` watermark), serves the Vite + React SPA, and exposes a health endpoint. The SPA renders an empty Digest route with TanStack Router + Query wired. Everything (agent/store/scheduler/API) lives in this one process — no external DB, broker, or hosted backend.

Establishes the single-process shape, the dev loop, and scoped permissions declared in `deno.json` with **zero `--unstable-*` flags**.

## Acceptance criteria

- [ ] A dev task boots the process; the SPA is served on localhost and a health endpoint returns OK.
- [ ] `node:sqlite` DB created via a migration runner; a `meta` table holds a nullable `last_pass` watermark.
- [ ] Empty Digest route renders (TanStack Router + Query in place).
- [ ] `deno.json` declares scoped permissions (`--allow-net/read/write/env`); no `--unstable-*` flag is used.
- [ ] Single Deno repo: backend process + `web/` SPA.

## Blocked by

None - can start immediately.
