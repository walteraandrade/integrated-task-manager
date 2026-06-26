<!-- SEED: re-run /impeccable document once there's code to capture the actual tokens and components. -->
---
name: Integrated Task Manager
description: A dense, terminal-native triage console for reaching defensible verdicts fast.
---

# Design System: Integrated Task Manager

## 1. Overview

**Creative North Star: "The Operator's Console"**

This is an instrument, not an app. It belongs to one tech lead who lives in a
terminal and reaches for it to clear an error backlog under load. The screen is a
console: dark, dense, monospaced, every row earning its place by changing what the
operator decides next. The references are `lazygit`, `k9s`, and `htop` for raw
information density and status-by-color-plus-label; Linear for calm restraint and
speed; Raycast for keyboard-first command flow. The feel is precise and
unsentimental — a sharp tool that stays quiet so the backlog is the only thing
shouting.

It explicitly rejects the **SaaS-cream / generic-AI** look (no cream/sand bg,
tracked uppercase eyebrows, identical card grids, hero-metric blocks, gradient
text), **Jira** (no cluttered chrome, nested panels, modal mazes, config sprawl),
**dashboard chartjunk** (no decorative gauges or sparkline soup), and anything
**consumer / playful** (no illustrations, no gamification).

**Key Characteristics:**
- Dark, restrained, monospace-forward.
- High information density; the long ugly backlog is the normal case.
- State is load-bearing: proposed / confirmed / stale / regression read instantly.
- Keyboard-first, optimized for the 100th session.
- Color always pairs with a label or glyph — never status by color alone.

## 2. Colors

A restrained dark palette: a cool near-black field, cool neutral text ramp, and a
small set of semantic signal colors reserved for verdict and state.

### Primary
- **Signal Accent** `oklch(0.72 0.16 250)` (signal blue): the single
  interactive/brand accent — focus rings, primary actions, the "needs-decision"
  cue. Used on ≤10% of any screen. Distinct from the green `actionable` verdict:
  blue = interaction, green = the actionable verdict itself.

### Neutral
- **Console Field** `[to be resolved]`: the cool near-black body background.
- **Surface Raise** `[to be resolved]`: one step up from the field for rows/panels (tonal layering, not shadow).
- **Ink** `[to be resolved]`: primary text, ≥4.5:1 on the field.
- **Muted Ink** `[to be resolved]`: secondary text, still ≥4.5:1 — never light-gray-for-elegance.
- **Hairline** `[to be resolved]`: 1px dividers and borders.

### Tertiary — Semantic Verdict/State (named roles)
Each verdict state gets one deliberate hue, always paired with a label/glyph:
- **Actionable** `[to be resolved]`, **False-positive** `[to be resolved]`, **Stale** `[to be resolved]`,
  **Monitor** `[to be resolved]`, **Wontfix** `[to be resolved]`, **Needs-info** `[to be resolved]`,
  **Regression** `[to be resolved]` (the reopened-after-quiet state — must be unmistakable).

### Named Rules
**The One Accent Rule.** A single signal accent carries interaction; verdict colors
are semantic, not decorative, and never borrowed for chrome.

**The No-Color-Alone Rule.** Every verdict/state is conveyed by color **and** a
label or glyph, so it survives grayscale and color blindness.

## 3. Typography

**Display Font:** `[mono family to be chosen at implementation]`
**Body Font:** `[same mono, or a technical sans companion — to be chosen]`
**Label/Mono Font:** the same monospace carries ids, metrics, stacktraces, code.

**Character:** Mono-forward and technical. The monospace is the protagonist — issue
ids, Sentry keys, metrics, stacktrace excerpts, and verdicts all align to a
character grid. Hierarchy comes from weight and size, not from a second decorative
family.

### Hierarchy
- **Display** (`[to be resolved]`): screen/section title only; restrained, no oversized hero type.
- **Headline** (`[to be resolved]`): triage-item / block headers.
- **Title** (`[to be resolved]`): row titles, signal identifiers.
- **Body** (`[to be resolved]`): rationale, root-cause prose; cap line length 65–75ch.
- **Label** (`[to be resolved]`): metric labels, status chips, keyboard hints.

### Named Rules
**The Character-Grid Rule.** Ids, keys, and metrics live in monospace and align to
the grid; never proportional-spaced where alignment carries meaning.

## 4. Elevation

Flat by default. Depth comes from **tonal layering** (Console Field → Surface Raise)
and 1px hairlines, not from drop shadows. Motion is **responsive** — feedback and
state transitions (hover, focus, enter/leave, value updates), no choreography.
Every transition honors `prefers-reduced-motion` with a crossfade or instant
fallback.

### Named Rules
**The Flat Console Rule.** No drop shadows for resting surfaces; separation is a
hairline or a one-step tonal shift. Shadows, if ever, are a transient response to
state, never decoration.

## 5. Components

*No component library exists yet (the current UI is ad-hoc inline styles). Real
components land on the next Scan-mode run of `/impeccable document`. Until then,
synthesize primitives from the rules above: flat rows, hairline dividers, mono
ids, one accent, semantic verdict chips with label+glyph.*

## 6. Do's and Don'ts

### Do:
- **Do** keep the field dark, cool, and quiet; let the backlog carry the urgency.
- **Do** pair every verdict/state with a label or glyph, not color alone (WCAG AA).
- **Do** align ids, keys, and metrics on the monospace character grid.
- **Do** make proposed vs confirmed vs stale vs regression unmistakable at a glance.
- **Do** keep the accent to ≤10% of any screen; reserve it for interaction + needs-decision.
- **Do** honor `prefers-reduced-motion` with a crossfade/instant fallback on every transition.

### Don't:
- **Don't** ship the SaaS-cream/generic-AI look: no cream/sand bg, tracked uppercase eyebrows, identical card grids, hero-metric blocks, or gradient text.
- **Don't** build it like Jira: no cluttered chrome, nested panels, modal mazes, or config sprawl.
- **Don't** add dashboard chartjunk: no decorative gauges, sparkline soup, or charts that don't drive a decision.
- **Don't** go consumer/playful: no illustrations, saturated playful palettes, or gamification.
- **Don't** use light-gray body text "for elegance"; muted text still hits 4.5:1.
- **Don't** convey status by color alone.
