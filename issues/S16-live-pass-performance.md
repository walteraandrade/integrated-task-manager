---
status: ready-for-agent
type: AFK
slice: S16
blocked_by: [S13]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Live Pass performance — bound per-Signal claude -p spawns
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — performance of the live Pass under `claude -p` (ADR 0007). Lower priority; do after S13.

## Problem

A live Pass enriches per Signal, and each enrichment spawns a `claude -p` subprocess (plus the ingest call). Run serially this makes a full Pass minutes-long and burns subscription rate-limit linearly with the backlog size. Acceptable for a tiny backlog, painful as it grows.

## What to build

Make a live Pass tolerable on a real backlog without changing the verdict/enrichment semantics.

- **Skip unchanged work**: don't re-enrich a Signal whose underlying data hasn't moved since its last enrichment (`enrichedAt` + the metrics snapshot already exist). Re-enrich only new/changed/regressed Signals.
- **Bounded concurrency**: run a small number of enrichment `claude -p` calls in parallel (a configurable cap, e.g. 2–4) rather than strictly serial — respecting subscription rate limits.
- **Progress + cancellation**: surface Pass progress (n/total enriched) via the job status from S13; allow a running Pass to be cancelled cleanly (kill in-flight `claude -p`).
- **Cost/log**: log per-Pass how many Signals were enriched vs skipped, and elapsed time, so the cost is visible (no silent truncation).

## Acceptance criteria

- [ ] A Pass re-enriches only Signals whose data changed since last enrichment; unchanged Signals are skipped.
- [ ] Enrichment runs with a configurable bounded concurrency, not strictly serial.
- [ ] Pass progress is observable via job status (S13); a running Pass can be cancelled.
- [ ] Per-Pass log reports enriched/skipped counts and elapsed time.
- [ ] Verdict/enrichment/regression semantics are unchanged; existing tests stay green.

## Blocked by

- `issues/S13-live-ingest-nonblocking.md` (needs the job-status/cancellation plumbing).
