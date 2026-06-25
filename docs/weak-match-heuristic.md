# Weak-match merge heuristic (S09)

> **STATUS: tune-later DEFAULT — pending human review.** S09's acceptance
> criterion #1 says this heuristic must be decided with a human. To keep momentum
> the coordinator picked a conservative default; the human gate is preserved
> **structurally** — weak matches are SUGGESTIONS only, never auto-merges, so
> nothing irreversible happens before review. Review and tune the constants below.

## Principle (ADR 0002 — err toward NOT-merging)

A missed merge leaves two separate Signals (recoverable later). A wrong merge
fuses two different problems and hides a real bug behind one already dismissed —
and you can't recover what you never noticed. So **every uncertain pair stays
separate**. The heuristic is deliberately strict; it would rather miss a real
duplicate than invent a false one.

## What it does (and does NOT do)

- `suggestMerges(signals)` is a **pure** pass, separate from `resolve()`. It emits
  `MergeSuggestion`s between already-formed Signals. It NEVER merges.
- `resolve()`'s structural strong-key grouping (the Signal identity) is left
  **untouched**. A weak match is a row in `merge_suggestion`, status `pending`.
- A human **confirms** (collapse) or **dismisses** (keep separate). Only confirm
  re-points overlay issues and drops the absorbed Signal.

## The signals scored

| Signal | Role | Weight |
| --- | --- | --- |
| Same exception/error type (leading class parsed from title) | **hard gate** — different types → never suggest | `SCORE_EXCEPTION_TYPE = 0.4` |
| Same `culprit` (exact, from enrichment) | strong booster | `SCORE_SAME_CULPRIT = 0.5` |
| Title Jaccard ≥ threshold (normalised tokens) | corroboration | `SCORE_TITLE_JACCARD = 0.4` |
| Same top stacktrace frame (optional) | minor booster | `SCORE_SAME_TOP_FRAME = 0.2` |

Title normalisation: lowercase, strip punctuation, drop id-like tokens
(`[0-9a-f]{6,}`) and bare numbers, then tokenise. So
`TypeError at user 4821` and `TypeError at user 9930` compare on their words.

## Emit rule (combined)

A pair is suggested **only when**:

1. **Exception-type gate passes** — both have a parseable exception class and they
   are identical. (No class, or different classes → never suggest.)
2. **AND** there is corroboration beyond the gate: **same culprit OR title
   Jaccard ≥ threshold**.
3. **AND** the combined score ≥ `EMIT_THRESHOLD`.

When uncertain → no suggestion.

## Constants (all named, in `src/signal/weak-match.ts`)

| Constant | Default |
| --- | --- |
| `TITLE_JACCARD_THRESHOLD` | `0.8` |
| `EMIT_THRESHOLD` | `0.8` |
| `SCORE_EXCEPTION_TYPE` | `0.4` |
| `SCORE_SAME_CULPRIT` | `0.5` |
| `SCORE_TITLE_JACCARD` | `0.4` |
| `SCORE_SAME_TOP_FRAME` | `0.2` |

With these defaults the gate (0.4) alone is below the 0.8 emit threshold, so a
shared exception type is never enough on its own — exactly the err-toward-not
-merging bias. Exception + culprit = 0.9; exception + title = 0.8.

## Surfacing & confirm flow

- Pending suggestions flow into the digest **needs-decision** block via
  `DigestInput.mergeSuggestions` (S08 extension point) and the
  `/api/merge-suggestions` route, each labelled a SUGGESTION with confirm +
  dismiss controls (`/api/merge-suggestions/:id/confirm|dismiss`).
- **Confirm collapse mechanism (DURABLE).** A merge must survive every Pass, and
  must never discard a human decision (ADR 0002). `resolve()` regroups strictly by
  each issue's intrinsic `sentryIssueId`/`linearIssueId` and ignores
  `overlay_issue.signal_id`, so simply re-pointing issues + deleting the absorbed
  Signal is undone on the next ingest (the intrinsic key regenerates it). So the
  collapse is recorded as **data the resolver honours**:
  - `signal_alias(absorbed_key → survivor_key)` (migration `0010_signal_alias`) is
    the durable record. A **post-resolve canonicalization** step in
    `persistResolution` folds absorbed keys into the survivor on EVERY Pass: any
    issue whose intrinsic key is aliased is re-pointed to the survivor, the survivor
    row is ensured, and the now-empty absorbed row is pruned. Aliases follow
    transitively (a→b→c). **The merge is durable across repeated Passes.**
  - **No CASCADE-drop of the absorbed side.** Confirm explicitly re-points the
    absorbed Signal's `verdict_history` and `writeback` rows to the survivor and
    reconciles the verdict: if the survivor has no verdict and the absorbed has a
    confirmed one, it is **carried over**; if both have verdicts, the survivor's
    stands and the absorbed history is **retained** (re-pointed) as context. A
    write-back marker is never lost, so the absorbed issue can't be re-posted to
    Linear. (Without this, `ON DELETE CASCADE` would silently discard a confirmed
    actionable verdict + its idempotency marker — an ADR-0002 violation.)
  - The whole confirm is **atomic** (single transaction, rollback on failure).
  - The survivor's verdict/state stays the single source of truth and propagates to
    every underlying Linear Issue (S02/S04 model). Survivor preference: a real
    strong-match (`sentry:`) Signal over a triage-debt (`linear:`) one, anchoring
    identity to the Sentry issue; tie-break on the lexically smaller key.
- **Reversibility.** Merges are currently **NOT reversible** — there is no un-merge
  action; the alias is permanent once confirmed. Adding un-merge (delete the alias
  row → next Pass re-splits by intrinsic key) is a candidate follow-up.
- Dedup: the pair is stored canonically (`key_a < key_b`, UNIQUE) so `(a,b)==(b,a)`
  and recompute never duplicates a pending/decided pair; a dismissed pair is not
  resurfaced.

## Open questions for the human (review/tune)

- Thresholds right? `0.8` Jaccard may be too strict for verbose Sentry titles.
- Should culprit alone (no title match) suffice, or require title too?
- Use real stacktrace fingerprints once enrichment exposes them (currently only
  the top-frame string heuristic).
- Should a confirmed merge be reversible (un-merge action)?
