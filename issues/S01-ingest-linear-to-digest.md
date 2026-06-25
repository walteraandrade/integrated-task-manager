---
status: ready-for-agent
type: AFK
slice: S1
blocked_by: [S0]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Ingest Linear issues into the Overlay and list them in the Digest
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

An on-demand action that pulls the error-stream issues from Linear via MCP (ADR 0001 — ingest from Linear, not directly from Sentry/PostHog), extracts the Sentry deep-link from each issue's attachments (the Linear→Sentry join key), and upserts one Overlay row per Linear Issue. The Digest shows them as a flat list — no Signal grouping and no Verdict yet. This is the thinnest end-to-end pipe: Linear MCP → Overlay store → SPA.

## Acceptance criteria

- [ ] A "Run ingest" trigger in the UI pulls error issues from Linear via MCP.
- [ ] Each Linear Issue is upserted into the Overlay (id, title, priority, labels, Sentry deep-link, created/updated).
- [ ] Sentry deep-link parsed from attachments; a missing link is tolerated (no crash).
- [ ] Digest lists the ingested issues; re-running ingest is idempotent (no duplicates).

## Blocked by

- `issues/S00-walking-skeleton.md`

## User stories

1, 2
