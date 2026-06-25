---
status: ready-for-agent
type: AFK
slice: S3
blocked_by: [S2]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Enrichment — follow Sentry deep-link and reason out a root cause
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The Enrichment Engine gives a context-poor Triage Item enough to decide. Via the embedded agent (Anthropic `toolRunner` + Sentry MCP), it follows the Sentry deep-link to pull `lastSeen`/`userCount`/`events`/stacktrace and has Claude reason out a root cause — there is no Seer access. PostHog impact is attached best-effort when a correlation exists (heuristic; no join key — ADR 0001). The resulting EnrichmentSummary is stored on the Overlay (reused later on write-back and across Passes) and shown in the Digest detail. This slice introduces the embedded agent + MCP wiring.

## Acceptance criteria

- [ ] Selecting a Triage Item runs enrichment: pulls Sentry metrics + stacktrace via MCP.
- [ ] Claude produces a root-cause summary stored on the Overlay.
- [ ] PostHog impact attached when correlatable; its absence is tolerated.
- [ ] Enrichment summary visible in the Digest detail view.

## Blocked by

- `issues/S02-signal-grouping-strong-match.md`

## User stories

8, 9, 11 (10 best-effort)
