---
status: ready-for-agent
type: AFK
slice: S12
blocked_by: [S3]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Chat deep-dive — interactive agent reusing the embedded agent
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

An interactive chat in the web UI for deep-diving a Triage Item, built with **TanStack AI** (AG-UI, streaming, tool-call rendering). It **reuses the same embedded agent** the Pass uses (ADR 0005 — one agent in the service), with MCP host-side so the browser never sees credentials. The chat has access to the selected Triage Item's enrichment/context.

## Acceptance criteria

- [ ] Chat panel streams responses from the embedded agent (the same agent the Pass uses).
- [ ] MCP tool calls render inline; credentials stay host-side.
- [ ] The chat has the selected Triage Item's enrichment/context available.

## Blocked by

- `issues/S03-enrichment.md`

## User stories

36
