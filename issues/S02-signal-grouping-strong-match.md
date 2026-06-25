---
status: ready-for-agent
type: AFK
slice: S2
blocked_by: [S1]
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Signal grouping (strong match) — group Linear Issues into Triage Items
---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md`

## What to build

The Signal Resolver groups Linear Issues into **Signals** by **strong match** — the same Sentry issue id appearing in two issues' attachments merges them into one **Triage Item** automatically (ADR 0002). Issues that match nothing become their own Signal, surfaced as triage debt (not hidden). Weak/heuristic matching is deferred to S9. The Digest now renders Triage Items (each a Signal wrapping 1+ Linear Issues) instead of raw issues.

## Acceptance criteria

- [ ] Two issues sharing the same Sentry issue id resolve to one Signal automatically.
- [ ] A no-match issue becomes a standalone Signal shown as triage debt.
- [ ] State on a Signal propagates to all its underlying Linear Issues (modeled even before Verdicts exist).
- [ ] Unit tests on the Signal Resolver: strong-match merge, no-match standalone (pure logic, mocked input).
- [ ] Digest renders Triage Items, each showing its underlying Linear Issues.

## Blocked by

- `issues/S01-ingest-linear-to-digest.md`

## User stories

3, 5, 6, 7
