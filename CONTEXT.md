# Integrated Task Manager

The triage layer that Linear's free plan lacks: it ingests the error backlog from Linear, enriches it from Sentry/PostHog, and helps a tech lead reach actionable decisions — keeping its own record of those decisions and writing them back to Linear on confirmation.

## Language

**Signal**:
The underlying real-world problem behind one or more reported errors — an error cluster as identified at the source (Sentry fingerprint / Sentry issue id, or PostHog issue). The Signal is what a triage decision is really *about*.
_Avoid_: error, bug, incident

**Work Item**:
Umbrella for anything the lead tracks in the unified view — a **Linear Issue** together with its **Overlay**. Subtypes: **Triage Item** (error stream) and **Captured Task** (request stream).

**Triage Item**:
A **Work Item** in the error stream: a **Signal** wrapping the 1+ **Linear Issues** that point to it, carrying a **Verdict** through the triage lifecycle. Backed by a Signal by definition.
_Avoid_: ticket, card, task

**Captured Task**:
A **Work Item** in the request stream: a **Linear Issue** born from a manually-captured external request (someone asks the lead to do something). Has no Signal and no Verdict — it is not triaged, only tracked. Its Overlay carries staleness/attention (e.g. "registered 5 days ago, untouched"). Trivial ones are created and closed at once; larger ones graduate into several Linear Issues.
_Avoid_: ticket, todo

**Linear Issue**:
The system-of-record record for a unit of work, for **both** streams — error issues are born by Sentry/PostHog push, **Captured Tasks** are registered manually. A representation of a Signal, not the Signal itself; the same Signal can surface as several Linear Issues over time.

**Overlay**:
Our store's per-issue state — everything Linear's free plan cannot represent: Signal grouping, **Verdict**, enrichment, and attention/change tracking ("what changed since yesterday"). The store is an overlay on Linear, **not** a parallel task list; nothing lives permanently outside Linear.

**Enrichment**:
The act of giving a context-poor Triage Item enough to decide — following the Sentry deep-link, pulling `lastSeen`/`userCount`/`events`/stacktrace (and PostHog impact when correlatable), and having **Claude** reason out a root cause. Items arrive context-poor; Enrichment is the system's core value — it automates today's manual "notice the Linear issue, then ask Claude to go to Sentry for details" step, run before any verdict. There is **no Seer access**: Claude performs the root-cause analysis Seer would. On an `actionable` confirmation, the Enrichment summary is written back as a Linear comment so the assigned dev inherits the context.

**Verdict**:
The disposition assigned to a Triage Item (e.g. actionable, false-positive, stale, monitor, wontfix, needs-info). Lives on the **Signal** and propagates to its Linear Issues.

**Proposed Verdict**:
A Verdict assigned by Claude — cheap, automatic, no side effects. The scheduled pass may compute these unattended. Re-evaluated on each pass: if the underlying data changed (e.g. the error recurred), it is recomputed and flagged as changed.

**Confirmed Verdict**:
A Proposed Verdict approved by the human. This — and only this — triggers write-back to Linear. Required even for trivial verdicts (batch approval is allowed; it is still confirmation).

**Owner**:
The dev responsible for an `actionable` Triage Item. A separate axis from **Verdict** — only meaningful when the Verdict is `actionable`, and changing it is not a re-triage. Assigned **only by the tech lead** (never auto-applied by Claude); maps to the Linear `assignee` on write-back.

**Delegation Suggestion**:
An optional, advisory candidate **Owner** proposed by Claude, derived from cross-referencing the dev's history in the affected code and their current open-task load. The human still decides. Deferred / out of v1 — gathering the inputs is costly.

**Pass**:
One run of the engine — scheduled or on-demand — that ingests from Linear, enriches, (re)computes **Proposed Verdicts**, and detects what changed since the previous Pass.
_Avoid_: run, sync, cycle

**Regression**:
A **Signal** previously dispatched (`false-positive` / `wontfix` / `stale`) that starts occurring again. Detected only because the **Overlay** is stateful. On detection it auto-reopens to `proposed` — the prior decision is kept as history/context, and nothing is written to Linear until the human re-confirms. Likely the product's highest-value capability.

**Digest**:
The scheduled output of a **Pass**: a decision worklist, **not** a status dashboard (browsing is the web UI's job). Three blocks — (1) needs your decision (`proposed` items + weak-merge suggestions), (2) changed since last Pass (new Signal, escalated Signal, **Regression**), (3) going stale (aging **Captured Tasks**, items stuck in `proposed`, approaching Linear SLA). Ranked by impact × recency × SLA.

## Flagged ambiguities

- "Duplicate" is **not** a manual verdict: two Linear Issues resolving to the same Signal are the same Triage Item by construction. A decision on the Signal propagates to all its Linear Issues.
- **Signal identity is layered.** Strong match (same Sentry issue id in the Linear attachment) → same Signal, automatic. Weak match (title/culprit/stacktrace heuristic) → Claude only *suggests* a merge; the human confirms. No match → its own Signal, surfaced as triage debt. Principle: **err toward not-merging** — two separate Signals is recoverable; fusing two different problems hides a real bug.

## Example dialogue

> **Dev:** Three `PrismaClientKnownRequestError` issues showed up in Linear over a month.
> **Lead:** That's one Signal, not three. One Triage Item wrapping three Linear Issues. If I decide it's not worth fixing, all three inherit that.
> **Dev:** And the one you marked false-positive in May is back in today's Digest.
> **Lead:** Right — that's a Regression. Last night's Pass enriched it, saw it recurring, and reopened it to `proposed`. My old call is kept as context. Nothing hit Linear yet; I confirm the new Verdict first.
> **Dev:** What about "rotate the prod DB password" you mentioned?
> **Lead:** That's a Captured Task, not a Triage Item — no Signal, no Verdict. I registered it as a Linear Issue and closed it. The Overlay just nags me if a Captured Task sits untouched.
