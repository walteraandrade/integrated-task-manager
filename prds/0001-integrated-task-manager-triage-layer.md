---
status: ready-for-agent
title: Integrated Task Manager — triage layer over free Linear
created: 2026-06-25
---

# Integrated Task Manager — triage layer over free Linear

> Vocabulary in this PRD follows `CONTEXT.md` (Signal, Work Item, Triage Item, Captured Task, Overlay, Enrichment, Verdict, Pass, Regression, Digest). Decisions defer to `docs/adr/0001–0006`. Stack is decided in ADR 0006: **TypeScript on Deno, one long-running local process** (embedded agent + scheduler + Overlay store + API) serving a **Vite + React SPA** (TanStack + TanStack AI). Overlay on `node:sqlite`; no external DB/broker/hosted backend.

## Problem Statement

As a tech lead, the team's error backlog lands in Linear because Sentry and PostHog push errors there — but Linear's free plan only *lists* those errors. It does not triage (that's a paid feature). So every error issue arrives context-poor: generic title, empty description, priority 0. To decide anything I have to manually notice the Linear issue, open the Sentry deep-link, read metrics and the stacktrace, ask Claude to reason about a root cause, then go back and act. There is no record of the decisions I make, so the same dismissed error reappears with no memory that I already judged it, and I can't tell what changed since yesterday. External requests ("rotate the prod DB password") arrive ad-hoc in chat and get lost. I want one program I run that does the triage Linear can't, remembers my decisions, and surfaces only the real actionables.

## Solution

A long-running local service with an embedded Claude agent, a persistent **Overlay** store, a scheduler, and a local web UI (ADR 0005). It ingests the error backlog from Linear (ADR 0001), groups Linear Issues into **Signals** (ADR 0002), **enriches** each context-poor Triage Item by following the Sentry deep-link and reasoning out a root cause with Claude, computes a **Proposed Verdict**, and detects **Regressions** because the Overlay is stateful. On a scheduled **Pass** it produces a **Digest**: a ranked decision worklist, not a status dashboard. The human confirms verdicts in the web UI (batch allowed); only a **Confirmed Verdict** writes back to Linear — a comment carrying the enrichment summary, plus status/assignee. The store is an **overlay** on Linear, never a parallel task list (ADR 0003): everything persists as a Linear Issue plus its Overlay. A second stream, **Captured Tasks**, lets the lead manually register external requests as Linear Issues (Claude drafts them); there is no chat integration (ADR 0004).

## User Stories

### Ingest & Signal grouping
1. As a tech lead, I want the service to ingest the error backlog from Linear, so that I work from the team's existing aggregation point and don't duplicate Linear's role.
2. As a tech lead, I want each Linear Issue's Sentry deep-link extracted from its attachments, so that the system has a join key to enrich from Sentry.
3. As a tech lead, I want two Linear Issues carrying the same Sentry issue id to be merged automatically into one Signal, so that one real problem is one Triage Item.
4. As a tech lead, I want issues that only *weakly* match (similar title/culprit/stacktrace) to be surfaced as a *merge suggestion* I confirm, never auto-merged, so that two different problems are never silently fused (ADR 0002).
5. As a tech lead, I want issues that match nothing to become their own Signal shown as triage debt, so that nothing is hidden.
6. As a tech lead, I want a decision on a Signal to propagate to all its Linear Issues, so that I never re-decide the same problem per-issue.
7. As a tech lead, I want "duplicate" to never be a manual verdict, so that I don't waste a decision on something the Signal model already expresses.

### Enrichment
8. As a tech lead, I want each Triage Item enriched before any verdict — following the Sentry link to pull `lastSeen`/`userCount`/`events`/stacktrace — so that I decide from data, not a generic title.
9. As a tech lead, I want Claude to reason out a root cause from the stacktrace and events (there is no Seer access), so that I get the analysis Seer would have given.
10. As a tech lead, I want PostHog impact correlated when possible, so that I see user-facing blast radius — accepting that PostHog correlation is heuristic until the PostHog→Linear push carries an id (ADR 0001).
11. As a tech lead, I want the enrichment summary stored on the Overlay, so that it can be reused on write-back and across Passes.

### Verdicts & confirmation
12. As a tech lead, I want Claude to compute a Proposed Verdict automatically and unattended during a Pass, so that work is pre-sorted before I look.
13. As a tech lead, I want Proposed Verdicts to have no side effects, so that automatic computation is always safe.
14. As a tech lead, I want to confirm verdicts in the web UI before anything is written, so that I stay in control of what hits Linear.
15. As a tech lead, I want to confirm trivial verdicts in batch, so that confirmation doesn't become busywork — while still being an explicit confirmation.
16. As a tech lead, I want only a Confirmed Verdict to trigger write-back, so that nothing reaches the team until I approve it.
17. As a tech lead, I want the verdict taxonomy to start from a generic set (actionable, false-positive, stale, monitor, wontfix, needs-info) and be refined with use, so that I'm not blocked on a perfect taxonomy up front.

### Write-back
18. As a tech lead, I want a confirmed `actionable` verdict to write the enrichment summary back as a Linear comment, so that the assigned dev inherits the context I built.
19. As a tech lead, I want to assign an Owner to an `actionable` item myself, mapping to Linear `assignee`, so that responsibility is explicit — and I want changing the Owner to not count as a re-triage.
20. As a tech lead, I want Claude to never auto-assign an Owner, so that delegation stays my call.

### Regression (highest-value)
21. As a tech lead, I want a previously dispatched Signal (`false-positive`/`wontfix`/`stale`) that starts occurring again to be detected as a Regression, so that dismissed problems can't silently return.
22. As a tech lead, I want a detected Regression to auto-reopen to `proposed` while keeping my prior decision as history, so that I have context without losing the audit trail.
23. As a tech lead, I want a Regression to write nothing to Linear until I re-confirm, so that re-surfacing is safe.

### Pass, Digest & staleness
24. As a tech lead, I want a scheduled Pass (default daily, morning) that ingests, enriches, recomputes Proposed Verdicts, and detects what changed since the previous Pass, so that the backlog is continuously triaged without my involvement.
25. As a tech lead, I want to trigger a Pass on demand, so that I can refresh before a standup.
26. As a tech lead, I want a Digest that is a decision worklist, not a status dashboard, so that I act instead of browse.
27. As a tech lead, I want the Digest split into three blocks — needs your decision, changed since last Pass, going stale — so that I triage by urgency.
28. As a tech lead, I want the Digest ranked by impact × recency × SLA, so that the highest-leverage decisions are on top.
29. As a tech lead, I want items stuck in `proposed`, aging Captured Tasks, and items approaching Linear SLA surfaced in the "going stale" block, so that nothing rots.

### Captured Tasks (request stream)
30. As a tech lead, I want to manually capture an external request by typing it or telling Claude, so that requests from chat don't get lost — without any chat integration (ADR 0004).
31. As a tech lead, I want Claude to draft the resulting Linear Issue, so that capture is fast.
32. As a tech lead, I want a trivial Captured Task to be created and closed at once, so that "did it, recording it" takes one step.
33. As a tech lead, I want a larger Captured Task to graduate into several Linear Issues, so that real work is tracked properly.
34. As a tech lead, I want Captured Tasks to carry no Signal and no Verdict — only staleness/attention on their Overlay — so that they're tracked, not triaged.
35. As a tech lead, I want the Overlay to nag me when a Captured Task sits untouched, so that registered requests don't stall.

### Interactive deep-dive
36. As a tech lead, I want a chat in the web UI that reuses the same embedded agent the Pass uses, so that I can deep-dive an item interactively with full context.

## Implementation Decisions

**Product shape (ADR 0005).** One long-running local service containing: an embedded Claude (Agent SDK) agent, a persistent Overlay store, a scheduler, and a local web UI. The scheduled Pass forces a headless agent inside the service; the interactive chat reuses that *same* embedded agent. MCP-server exposure of the Overlay is deferred — purely additive, easy to add later.

**Stack (ADR 0006).** TypeScript on Deno 2, one long-running local process = the whole backend (agent + store + scheduler + API/SSE). Embedded agent: Anthropic SDK `toolRunner`, model `claude-opus-4-8`, adaptive thinking + per-Pass `effort`; **self-hosted** loop (not Managed Agents) — no time limit, reaches the local Overlay store and the user's own MCP credentials; Linear/Sentry/PostHog wired host-side. Overlay store: **`node:sqlite`** (stable, built-in, no `--unstable`/FFI; synchronous → short/idempotent writes). Scheduler: **catch-up-on-launch** (stale-watermark in SQLite) + on-demand — *not* `Deno.cron`, since the machine is frequently off and any in-process cron misses runs. UI: Vite + React SPA — TanStack Router + Query for the Digest, **TanStack AI** for the chat deep-dive — served by the same process. Zero `--unstable-*` flags; scoped permissions. One Deno repo: process + `web/`, no external DB/broker/hosted backend. (Tooling: backend type-checks via `deno check`; TS7/`tsgo` optional for the frontend type-check + LSP only, reversible — RC, not GA.)

**Ingest direction (ADR 0001).** Ingest from Linear only; reach into Sentry/PostHog on demand during enrichment. The Sentry deep-link in the Linear issue's attachments is the Linear→Sentry join key. Accepted limitation: PostHog-origin errors have no PostHog id on the Linear issue, so PostHog correlation is heuristic.

**Store is an overlay (ADR 0003).** Linear is the system of record for both streams. The store holds only what the free plan can't represent: Signal grouping, Verdicts, enrichment, attention/change tracking. Anything the user persists must map onto a Linear Issue plus Overlay — never a store-only entity.

### Modules

- **Linear Ingest** — `ingest() → RawIssue[]`. Pulls error issues and Captured-Task issues; extracts the Sentry deep-link from attachments. Boundary module wrapping the Linear MCP.
- **Signal Resolver** — `resolve(issues, overlay) → { signals, mergeSuggestions }`. Strong match (same Sentry issue id) auto-merges into one Signal. Weak match (title/culprit/stacktrace heuristic) yields a `mergeSuggestion` only — never an automatic merge. No match → standalone Signal flagged as triage debt. Pure; depends only on issue data + existing overlay. Encodes ADR 0002.
- **Enrichment Engine** — `enrich(signal) → EnrichmentSummary`. Follows the Sentry link to pull `lastSeen`/`userCount`/`events`/stacktrace; heuristically correlates PostHog impact; invokes Claude for root-cause analysis (no Seer). Output is persisted on the Overlay.
- **Verdict Engine** — `propose(signal, overlay) → ProposedVerdict`. Computes a Proposed Verdict from enrichment + Overlay history, no side effects. Detects Regression: a Signal whose Overlay shows a prior dispatched verdict (`false-positive`/`wontfix`/`stale`) that is now recurring → emits `proposed` with `isRegression`, preserving the prior decision as history. Recomputes and flags `changed` when underlying data moved since the last Pass. Pure decision logic.
- **Overlay Store** — persistence of per-issue state (Signal grouping, Verdict, enrichment, attention/change tracking) plus `diffSince(pass) → OverlayChange[]` reporting new Signals, escalations, and Regressions since a given Pass. The net-new component.
- **Pass Orchestrator / Scheduler** — `runPass() → PassResult`. Sequences ingest → resolve → enrich → propose → change-detection; runs on schedule (default daily morning — config) and on demand. The headless agent lives here.
- **Digest Builder** — `build(passResult) → Digest`. Assembles three blocks (needs-decision, changed-since-last-Pass, going-stale) ranked by impact × recency × SLA. Pure transform.
- **Write-back** — `writeBack(confirmed) → void`. Fires only on a Confirmed Verdict. For `actionable`: posts the enrichment summary as a Linear comment and sets status/assignee (assignee = Owner, set by the lead only). Boundary module wrapping the Linear MCP write path.
- **Capture** — `capture(text) → LinearIssue`. Manual entry (typed or via Claude); Claude drafts the Linear Issue. Trivial → create-and-close; larger → graduate into several issues. No chat ingestion (ADR 0004).
- **Embedded Agent + Web UI** — one Agent SDK agent shared by the headless Pass and the interactive chat; local UI for confirmations (default localhost-only). Confirmation supports batch approval.

### Contracts & rules

- **Verdict taxonomy** starts generic — actionable, false-positive, stale, monitor, wontfix, needs-info — refined with use. Not frozen.
- **Owner** is a separate axis from Verdict, meaningful only when `actionable`; set by the lead, never by Claude; maps to Linear `assignee`; changing it is not a re-triage.
- **Proposed → Confirmed** is the only path to a side effect. Proposed verdicts (including those from an unattended Pass) never touch Linear.
- **Duplicate is not a manual verdict**; it is expressed structurally by the Signal model.
- A **Verdict lives on the Signal** and propagates to all its Linear Issues.

## Testing Decisions

**What makes a good test here:** assert external behavior (inputs → outputs) of a module, not its internals. Linear/Sentry/PostHog enter as mocked data at module boundaries — no live MCP calls in tests. Tests should survive a refactor of how a module computes its result.

**Modules to test in isolation:**

- **Signal Resolver** (primary). Cases: same Sentry id → single Signal (auto-merge); weak match → a `mergeSuggestion` and *no* merge; no match → standalone Signal flagged as triage debt; a confirmed merge collapses correctly; a decision on a merged Signal propagates to all underlying Linear Issues. This is the highest-value target — a wrong merge hides a real bug (ADR 0002).
- **Verdict Engine**. Cases: proposed verdict computed from given enrichment + history; Regression detection (prior `false-positive`/`wontfix`/`stale` now recurring → `proposed` + `isRegression`, prior decision retained, nothing written); `changed` flag when data moved since last Pass; proposed verdicts assert no side effects.
- **Digest Builder**. Cases: each item routed to the correct block (needs-decision / changed / going-stale); ranking order matches impact × recency × SLA; staleness inputs (stuck `proposed`, aging Captured Tasks, approaching SLA) land in going-stale.
- **Overlay Store — `diffSince` only.** Cases: new Signal, escalated Signal, and Regression are reported across two Passes. CRUD is intentionally *not* unit-tested to avoid testing implementation details of the persistence engine.

**Prior art for the tests:** the gather→score→topo-sort engine in **sybil** (`~/.claude/skills/sibyl/`) is the closest analog for testing a pure scoring/ranking pipeline over mocked inputs — reuse its test shape for Digest Builder and the Verdict Engine.

## Out of Scope

- **MCP-server exposure** of the Overlay for terminal-driving (ADR 0005, deferred — additive later).
- **Chat integration** (Teams/Slack/any source) for auto-capturing requests (ADR 0004). Capture is manual.
- **Delegation Suggestion** — Claude proposing a candidate Owner from code history + task load. Deferred; gathering inputs is costly.
- **Seer access** — Claude does the root-cause analysis instead.
- **Closing the PostHog↔Linear join gap** — would require changing the PostHog→Linear push to carry an id/fingerprint; correlation stays heuristic for now (ADR 0001).
- **A status dashboard** — the Digest is a decision worklist; general browsing is the web UI's job, not the Digest's.
- **Overlay CRUD unit tests** — see Testing Decisions.

## Further Notes

- **Reuse map:** sybil's gather→score→topo-sort engine + dated-session/cache model is ~70% of the Pass/Digest core (read-only, flat-file, blind to Linear/Sentry/PostHog — adapt, don't depend on it). The triage skills (`triage`/`to-issues`/`to-prd`) contribute the state-machine and Agent-Brief shapes but target GitHub Issues; adapt for Linear. Homer's Bubbletea+SQLite TUI is inspiration only.
- **Grounded data shapes** (from real MCP reads): Linear team `Engenharia` (ENG) exposes priority, labels (`source:*`, `sentry:*`, `repo:*`, `auto-triaged`, Bug/Feature/Improvement), `stateHistory`, `relations.duplicateOf`, `gitBranchName`, SLA fields, and the Sentry deep-link in attachments. Sentry `search_issues` gives status/category/userCount/events/firstSeen/lastSeen/culprit; `get_sentry_resource` gives fingerprint/stacktrace. PostHog error-tracking issues give occurrences/users/sessions/fingerprint/first-last-seen.
- **`false-positive` cannot be auto-decided** — Users:0 is ambiguous (backend errors legitimately have 0 users). Keep human confirmation.
- **me-vs-team routing** signals: Linear `sentry:*`/`repo:*` labels + assignee + `gitBranchName`.
- **Deferred impl-time config** (sensible defaults, not architectural): Pass cadence (daily morning), Captured-Task capture UX (web form vs chat), write-back dry-run (largely covered by proposed→confirmed), staleness thresholds + `monitor` re-alert threshold, web UI security (localhost-only).
- Next step after this PRD: decide the stack, then `/to-issues` to slice into tracer-bullet vertical issues.
