---
status: ready-for-agent
type: AFK
slice: S14
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Harden live ingest JSON — UUID id + Sentry-link capture (strong-match join key)
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — robustness of the live `claude -p` ingest (ADR 0007).

## Problem (found by live dogfooding)

The live ingest `claude -p` returns strict JSON, but nondeterministically: it sometimes puts the Linear **`identifier`** (e.g. `ENG-198`) in the `id` field instead of the **UUID**, and sometimes **omits the Sentry attachment `url`** even when the issue has one. Both degrade the strong-match Signal grouping (S02), whose join key is the Sentry issue id parsed from the attachment link. ADR 0007 anticipated this strict-JSON nondeterminism; the mapper already drops malformed rows safely, but the strong-match rate suffers.

## What to build

Tighten the ingest contract so the join key survives reliably, while keeping the cost low.

- **Prompt**: make `INGEST_PROMPT` (`src/linear/claude-adapter.ts`) demand the **UUID `id`** explicitly (distinct from `identifier`) and the attachment **`url` verbatim** for every attachment (especially the Sentry deep-link). State that the Sentry link is required when present.
- **Round-trips**: if the Linear MCP `list_issues` can return attachments inline (or in fewer calls), prefer that over the per-issue `get_attachment` loop — fewer round-trips both speeds ingest and reduces the chance of dropped fields. Keep correctness of the Sentry link as the priority.
- **Mapper validation/normalization** (`mapIngestResult`): detect when `id` looks like an `identifier` (e.g. matches `^[A-Z]+-\d+$`) and recover/flag rather than silently mis-key; tolerate missing attachment fields without losing an otherwise-valid issue. Log a concise count of dropped/recovered rows per ingest.

## Acceptance criteria

- [ ] Ingest JSON reliably carries the UUID `id` (not the `identifier`) and the Sentry attachment `url` when present.
- [ ] The mapper recovers/flags an `identifier`-shaped `id` instead of mis-keying the Overlay row.
- [ ] Strong-match grouping (S02) keys correctly off the captured Sentry issue id for live-ingested issues.
- [ ] Ingest uses the fewest Linear MCP round-trips that still capture the Sentry link.
- [ ] Per-ingest log reports dropped/recovered row counts (no silent truncation).
- [ ] Existing tests stay green; add mapper tests for the `identifier`-as-id and missing-attachment cases.

## Blocked by

None. (Composes with S13; can land independently.)
