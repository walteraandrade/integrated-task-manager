---
target: digest console (web/src/routes/digest.tsx)
total_score: 35
p0_count: 0
p1_count: 0
timestamp: 2026-06-26T11-42-17Z
slug: web-src-routes-digest-tsx
---
# Critique — Digest Console (`web/src/routes/digest.tsx`) — post-harden/clarify/layout pass

## Design Health Score

| # | Heuristic | Score | Δ | Key Issue |
|---|-----------|-------|---|-----------|
| 1 | Visibility of System Status | 4 | = | comprehensive; undo toast now also surfaces pending-confirm state |
| 2 | Match System / Real World | 4 | +1 | ranking score now carries a visible bar + legend tooltip (impact × recency × SLA, 0–1) |
| 3 | User Control and Freedom | 3 | +1 | undo window makes confirm recoverable; once the window commits, no in-UI unconfirm (regression reopens server-side) |
| 4 | Consistency and Standards | 3 | = | clean single chip/token system; queue still folds verdict+status into one chip while detail splits glyph+chip |
| 5 | Error Prevention | 4 | +2 | the irreversible write-back is now staged behind a uniform undo window (single key, button, and batch) |
| 6 | Recognition Rather Than Recall | 3 | = | hints bar + score tooltip help; override verdict meanings still need domain recall |
| 7 | Flexibility and Efficiency | 4 | = | keyboard-first, batch, single-key actions |
| 8 | Aesthetic and Minimalist Design | 4 | = | denser-but-cleaner queue after dropping the redundant reason |
| 9 | Error Recovery | 3 | +1 | errors are now plain-language with a one-click Retry; messages are still somewhat generic |
| 10 | Help and Documentation | 3 | +1 | contextual tooltips added (score legend, "writes back to Linear"); still no searchable help |
| **Total** | | **35/40** | **+6** | **Good (top of band)** |

## Anti-Patterns Verdict

**Still not AI-generated.** No regressions: dark, mono-forward, flat, no slop tells.

- **LLM assessment**: passes. The polish + harden pass tightened it without adding decoration.
- **Deterministic scan**: `detect.mjs` over `web/src/digest`, `web/src/routes`, `web/src/chat` → **0 findings** (exit 0). The data-driven `--score` inline custom property is a legitimate dynamic value, not a hardcoded style.
- **Visual overlays**: not injected; evidence is rendered screenshots of queue (score bars), the confirm undo toast (with countdown rail), and the Tasks view (triage controls correctly hidden). Undo cancel verified against the API (signals stayed `proposed`).

## Overall Impression

The previous run's single biggest risk — an irreversible one-keystroke write-back — is resolved with an undo window that keeps the keyboard-first flow fast. Score legibility and error recovery also moved up. What remains is lower-stakes: a11y refinement of the queue row, the queue/detail status-representation nuance, and untested responsive behavior.

## What's Working

- **Safe-by-default Confirm.** Uniform undo window across single/button/batch; accidental `c` is recoverable; commit fires automatically so power-users aren't slowed.
- **Legible ranking.** Score is now a bar + number + legend, not an opaque float.
- **Recoverable errors.** Plain-language messages with one-click Retry everywhere.

## Priority Issues

- **[P2] Nested interactive targets in the queue row.** Each `<li>` holds a row `<button>` plus a separate checkbox; linear screen-reader traversal hits two controls per item. Consider a single control model or clearer grouping/labelling.
  - **Suggested command**: `/impeccable harden`
- **[P2] Responsive behavior unverified.** The list-detail split is desktop-tuned; mobile/tablet reflow and a collapsed single-pane mode haven't been validated.
  - **Suggested command**: `/impeccable adapt`
- **[P3] Status representation differs queue vs detail.** Queue chip reads "actionable (proposed)"; detail uses a separate "Proposed" glyph + bare "actionable" chip. Defensible by context, but unifiable.
  - **Suggested command**: `/impeccable layout`
- **[P3] No post-commit unconfirm.** Once the undo window elapses, the only path back is a server-side regression reopen. A manual "reopen/unconfirm" could close the loop.
  - **Suggested command**: `/impeccable harden`
- **[P3] No searchable help.** Tooltips exist where they matter; there is still no overview of states/shortcuts beyond the hint bar.
  - **Suggested command**: `/impeccable onboard`

## Persona Red Flags

**Alex (Power User)**: well served — undo window doesn't slow him, score bar reads at a glance. Minor: still no post-commit unconfirm if he lets the window lapse on a wrong call.

**Sam (Accessibility)**: focus-visible, color+label states, reduced-motion, retry affordances. Red flag: the double interactive target per queue row (row button + checkbox) remains.

**The Operator (project persona)**: the one-keystroke-to-Linear footgun is fixed — the undo window directly serves this user's fast-day failure mode.

## Minor Observations

- The undo toast's countdown duration (5000ms) is duplicated between `digest.tsx` (`CONFIRM_UNDO_MS`) and the CSS keyframe; keep them in sync if changed.
- Confirmed (`✓`, `--v-actionable`) and proposed (`○`, `--accent`) glyphs are both green; shape + label carry the distinction.

## Questions to Consider

- Should the undo window also cover Override (a re-triage that resets confirm), or is that low-stakes enough to stay immediate?
- Is a collapsed single-pane mode worth it for occasional mobile triage, or is this a desktop-only tool by intent?
