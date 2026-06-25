---
status: ready-for-agent
type: AFK
slice: S13
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Non-blocking ingest/Pass + configurable claude -p timeout
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — hardening of the live `claude -p` path (ADR 0007).

## Problem (found by live dogfooding)

In live mode the on-demand `POST /api/ingest` and the boot catch-up Pass run a `claude -p` that exceeds the wrapper's **120s timeout** (`DEFAULT_TIMEOUT_MS` in `src/agent/claude-cli.ts`) — the live ingest does a per-issue `get_attachment` loop against the hosted Linear MCP (many sequential round-trips). Result: `claude -p exited 143` (SIGTERM), the catch-up Pass fails (watermark correctly left stale), and the UI "Run ingest" button stays "running…" then errors. The synchronous request model makes a minutes-long agent call a blocking call.

## What to build

Make the agent-backed triggers non-blocking and give long live calls room to finish.

- **Non-blocking `POST /api/ingest` and `POST /api/pass`**: start the work in the background and return immediately (e.g. `202 {status:"started"}`). Track job state in-memory (idle / running / error + lastError + finishedAt) so a second trigger while one is running does not double-run (return the current status instead). Mirror the existing non-blocking catch-up-on-launch shape (`src/pass/scheduler.ts`).
- **Expose job status** so the UI can poll: either `GET /api/jobs` or a `jobs` field on `GET /api/digest` (`{ingest:{state,...}, pass:{state,...}}`).
- **UI**: the "Run ingest" / "Run pass" buttons trigger, then poll `/api/digest` on an interval while the job is `running`; drive the "running…" state from the job status (not from the mutation promise). On completion, refetch and clear.
- **Timeout**: make the `claude -p` timeout configurable (e.g. `ITM_CLAUDE_TIMEOUT_MS`) and use a larger value for ingest/Pass (e.g. 600s) as a safety net. A timeout must be **caught** and recorded as a job error — never an uncaught 500 / log spam.
- Background-job failures must not crash the server and must leave the watermark unchanged (retry next launch), as today.

## Acceptance criteria

- [ ] `POST /api/ingest` and `POST /api/pass` return immediately with a "started" status; the work runs in the background.
- [ ] Job status is queryable; a second trigger while running does not start a duplicate run.
- [ ] UI shows "running…" from job status and refreshes results when the job finishes (no permanently-stuck button).
- [ ] `claude -p` timeout is configurable and larger for ingest/Pass; a timeout surfaces as a job error, not an unhandled 500.
- [ ] A failed/timed-out background Pass leaves `last_pass` stale and does not crash the server.
- [ ] All existing tests stay green; add tests for the job tracker (single-flight) and the non-blocking route returning "started".

## Blocked by

None.
