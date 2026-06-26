# Product

## Register

product

## Users

A tech lead (single power user) triaging an error backlog. Context: focused triage
sessions, often reacting to a digest of what needs a decision, what changed since
the last Pass, and what's going stale. They live in dev tools and a terminal; they
want to reach a defensible **verdict** per Signal fast and move on. The job:
turn context-poor Linear issues + Sentry/PostHog evidence into confirmed decisions,
with nothing written back until they say so.

## Product Purpose

The triage layer Linear's free plan lacks. Ingests the error backlog, enriches each
item from Sentry/PostHog, surfaces a proposed verdict with its evidence, and writes
the decision back to Linear only on confirmation. Success: the lead clears the
needs-decision queue quickly and trusts every proposed verdict because the evidence
behind it is one glance away. The UI's job is to make the decision, not to decorate it.

## Brand Personality

Dense, fast, terminal-native. Voice is precise and unsentimental — a serious
power-user instrument, not a consumer app. It should feel like a sharp dev tool:
high information density, keyboard-first, no hand-holding. Calm under load; the
interface stays quiet so the backlog is the only thing shouting.

## Anti-references

- **SaaS-cream / generic AI template.** No cream/sand body bg, tracked uppercase
  eyebrows, identical card grids, hero-metric blocks, gradient text.
- **Jira.** Explicitly not Jira — no cluttered chrome, nested panels, modal mazes,
  or enterprise-config sprawl. (Linear is a good positive reference for restraint
  and speed; don't clone it, but its calm density is the right neighborhood.)
- **Dashboard chartjunk.** No decorative gauges, sparkline soup, or charts that
  don't drive a decision. Every datum earns its place by changing what the lead does.
- **Consumer / playful.** No cute illustrations, playful saturated palettes, or
  gamification.

## Design Principles

- **Decision over display.** Every surface drives a verdict or an action. If a pixel
  doesn't help the lead decide, it's noise.
- **Verifiable confidence.** A proposed verdict is only trustworthy if its evidence
  (enrichment, metrics, root cause, history) is one glance away. Show the work.
- **State honesty.** Proposed vs confirmed, stale, regression-reopened, written-back
  — these states are load-bearing and must read instantly and unambiguously.
- **Power-user speed.** Keyboard-first, dense, fast paths over discoverability hand-rails.
  Optimize for the 100th session, not the first.
- **Quiet under load.** A long, ugly backlog is the normal case. The chrome stays calm
  so the content carries the urgency.

## Accessibility & Inclusion

Target WCAG 2.1 AA: body text ≥4.5:1 contrast, focus-visible on all interactive
elements, full keyboard operability. Verdict / status must never be conveyed by color
alone (pair with label, icon, or shape) so it survives color blindness and grayscale.
Honor `prefers-reduced-motion` with crossfade/instant fallbacks for every animation.
