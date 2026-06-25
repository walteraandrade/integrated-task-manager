---
status: resolved-no-change
type: HITL
slice: S18
blocked_by: []
prd: prds/0001-integrated-task-manager-triage-layer.md
title: Sentry-link parser accepts only numeric ids — confirm real attachment format (shortId?)
---

## Resolution (2026-06-25) — no change needed

Inspected real Sentry→Linear integration attachments on live ENG issues. The
attachment `url` is **numeric**, in two shapes, both parsed correctly by
`parseSentryLink`:

- ENG-97 attachment: `https://sentry.io/organizations/smarthow/issues/7574541785/events/<eventId>/` → `sentryIssueId=7574541785` ✓
- ENG-2 link: `https://smarthow.sentry.io/issues/7555993364/?referrer=Linear` → `sentryIssueId=7555993364` ✓
- shortId form `…/issues/API-3X` → rejected (`undefined`), but this form only
  appears as **display text / in the MCP**, never as an attachment href.

The numeric-only requirement is therefore **correct** for real attachments; no
parser change. Verified by running `parseSentryLink` against the live URLs.
Original concern below retained for context.

---

## Parent

`prds/0001-integrated-task-manager-triage-layer.md` — the strong-match join key
(S02) is the Sentry issue id parsed from the Linear attachment deep-link.

## Problem (found during S15 Part D)

`parseSentryLink` (`src/linear/sentry-link.ts`) only accepts a **numeric** segment
after `/issues/` (`/^\d+$/`). The Sentry MCP and the Sentry UI surface the issue
**shortId** form instead (e.g. `https://smarthow.sentry.io/issues/API-3X`). If the
real Sentry→Linear integration attaches shortId links, ingest would not derive a
strong-match key and the issue would never form a Sentry-keyed Signal — silently
degrading grouping/enrichment for every live issue.

S15 Part D was decoupled from this by seeding the join key directly, so the gate +
write-back proof stands regardless. This is the one open question that blocks
relying on **live ingest** forming Signals.

## What to do (human-run first)

1. Inspect a real Linear issue created by the Sentry integration and read the
   actual attachment `url`(s) — numeric (`…/issues/4509…/`) or shortId
   (`…/issues/API-3X`)? Both forms may appear.
2. If shortId links occur, extend `parseSentryLink` to also accept a shortId
   (`/^[A-Z0-9]+-[A-Z0-9]+$/` after `/issues/`) and confirm the Sentry adapter's
   `getIssue`/`getResource` resolve a shortId via the MCP (they appear to — the
   MCP `get_sentry_resource` accepts shortId). Add parser tests for both shapes.
3. If only numeric links occur in practice, document that and close.

## Acceptance criteria

- [ ] Real Sentry→Linear attachment URL format confirmed (numeric and/or shortId).
- [ ] If shortId is used live, `parseSentryLink` accepts it and yields a working
      join key end-to-end (ingest → strong-match Signal → enrichment).
- [ ] Parser tests cover whichever forms occur live.

## Blocked by

None.
