---
target: digest console (web/src/routes/digest.tsx)
total_score: 29
p0_count: 0
p1_count: 1
timestamp: 2026-06-26T11-10-02Z
slug: web-src-routes-digest-tsx
---
# Critique — Digest Console (`web/src/routes/digest.tsx`)

## Design Health Score

| # | Heuristic | Score | Key Issue |
|---|-----------|-------|-----------|
| 1 | Visibility of System Status | 4 | last-pass, "N to decide", job banners, proposed/confirmed glyphs, writeback ✓, polling — comprehensive |
| 2 | Match System / Real World | 3 | domain language is right for the tech lead, but the ranking score (0.64) has no visible scale/meaning |
| 3 | User Control and Freedom | 2 | Confirm writes back to Linear with no undo; "Confirm all proposed" fires irreversibly in one click |
| 4 | Consistency and Standards | 3 | single chip/token system is clean; queue folds verdict+status into one chip while detail splits glyph+chip |
| 5 | Error Prevention | 2 | single-key `c` and batch "Confirm all" trigger irreversible external writeback with no guard |
| 6 | Recognition Rather Than Recall | 3 | keyboard hints bar helps; score scale + verdict meanings still require domain recall |
| 7 | Flexibility and Efficiency | 4 | keyboard-first (j/k, single-key actions), batch confirm — genuinely power-user grade |
| 8 | Aesthetic and Minimalist Design | 4 | dense, dark, no chartjunk, every element earns its place |
| 9 | Error Recovery | 2 | errors surface raw fetch strings ("enrich failed: 500"), no recovery path |
| 10 | Help and Documentation | 2 | only a few title tooltips; no legend for scores/states/shortcuts |
| **Total** | | **29/40** | **Good** |

## Anti-Patterns Verdict

**Does this look AI-generated? No.** This is the rare generation that actively rejects the SaaS-cream/generic-AI template: dark cool field, monospace-forward, flat (hairlines not shadows), no eyebrows, no identical card grids, no hero-metric, no gradient text. It reads as a deliberate terminal-native instrument.

- **LLM assessment**: passes the slop test. The category-reflex check is the one caveat — "internal dev triage tool → dark terminal aesthetic" is a plausible second-order reflex, and that's the lane chosen. But it's executed with genuine domain specificity (verdict semantics, the list-detail triage loop) rather than generic dark-dashboard filler, so it earns the lane.
- **Deterministic scan**: `detect.mjs` over `web/src/digest`, `web/src/routes`, `web/src/chat` → **0 findings** (exit 0). No hardcoded hex, no off-token sizes, no side-stripes (the one banned stripe in VerdictPanel was removed in the polish pass).
- **Visual overlays**: not injected; evidence is direct rendered screenshots of default / detail / proposed / confirmed / tasks states.

## Overall Impression

Strong, opinionated, and on-brief. The list-detail console does the core job well: scan the ranked queue, open a Signal, see the evidence, decide. The single biggest opportunity is **safety on the irreversible Confirm path** — a keyboard-first tool that writes to Linear on a single `c` keystroke (and a one-click "Confirm all") needs a guard. Second is **legibility of the ranking score**, which is currently an unexplained number.

## What's Working

- **Genuine identity.** Terminal-native, dense, calm-under-load. It looks like a tool a tech lead would actually want, not a template.
- **Power-user efficiency.** j/k navigation, single-key actions, and batch confirm make the "drain the queue" loop fast.
- **State honesty.** proposed / confirmed / regression / triage-debt are all conveyed by color **and** glyph/label — survives grayscale and colorblindness.

## Priority Issues

- **[P1] Irreversible Confirm has no guard.** `c` (single key) and "Confirm all proposed (N)" both post to Linear (comment + status) with no confirmation and no undo. An accidental keystroke ships a verdict.
  - **Why it matters**: the primary action is destructive/external and the fastest path to it is one keypress; the target user moves fast.
  - **Fix**: confirmation step for batch confirm; a brief undo window or a "double-tap c to confirm" for single; visually distinguish the irreversible action.
  - **Suggested command**: `/impeccable harden`
- **[P2] The ranking score is opaque.** `0.64` appears with no scale, legend, or visual. The user can't tell good from bad or what drives ranking.
  - **Fix**: a tiny inline bar or a legend/tooltip ("impact × recency × SLA, 0–1"); right-align consistently.
  - **Suggested command**: `/impeccable clarify` (copy/legend) + `/impeccable layout` (mini bar)
- **[P2] Raw error messages.** Failures render the thrown string ("Enrich failed: Error: enrich failed: 500"). Not plain-language, no retry.
  - **Fix**: human-readable error + a retry affordance.
  - **Suggested command**: `/impeccable clarify`
- **[P2] Queue reason truncates to noise.** On rows with 2 chips the reason collapses to "confir…". Either drop it when redundant with the block, or give it the full second line.
  - **Fix**: hide reason when it restates the block; otherwise full-width line 2 with a title tooltip.
  - **Suggested command**: `/impeccable layout`
- **[P3] Toolbar triage controls persist on the Tasks view.** "N to decide" and the batch-confirm buttons stay visible on the Tasks tab where they don't apply.
  - **Fix**: scope those controls to the triage view.
  - **Suggested command**: `/impeccable layout`

## Persona Red Flags

**Alex (Power User)**: mostly served — keyboard nav, batch, density. Red flags: "Confirm all" is a footgun with no guard; the `0.64` score is unexplained so ranking can't be trusted at a glance.

**Sam (Accessibility)**: focus-visible global, color+label on every state, reduced-motion handled — solid. Red flags: each queue item nests a `<button>` row plus a separate checkbox inside the `<li>` (double interactive target per row can confuse linear screen-reader traversal); raw error strings in `role="alert"` are unhelpful when announced.

**The Operator (project persona — the tech lead)**: lives in the keyboard. The single-key `c` → irreversible Linear writeback is the exact failure mode this person will hit on a fast day. Everything else fits their mental model well.

## Minor Observations

- Confirmed glyph (`✓` in `--v-actionable`) and proposed glyph (`○` in `--accent`) are both green; the shape + label carry the distinction, but a non-green confirmed tone would separate "done" from "needs you" even faster.
- Queue shows the same Signal in both needs-decision and going-stale (correct by design); a subtle "already above" hint could reduce double-takes.

## Questions to Consider

- What would make the irreversible Confirm feel safe without slowing the power user down?
- Does the ranking score need to be a number at all, or would a 3-tier visual (high/med/low) read faster?
- Should errors offer a one-click retry given every action is a single endpoint call?
