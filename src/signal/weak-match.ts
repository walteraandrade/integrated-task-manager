import type { Signal } from "./resolver.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";

// Weak matching is a SEPARATE pass from resolve(): it never merges. It only emits
// SUGGESTIONS between already-formed Signals — a human confirms before any collapse
// (ADR 0002: err toward not-merging; a wrong merge hides a real bug, a missed one
// is recoverable). resolve()'s structural strong-key grouping stays untouched.

// A Signal pair (a,b) the heuristic thinks are the same underlying problem, with a
// combined score and the reasons it fired. signalKeys are SORTED so (a,b)==(b,a).
export type MergeSuggestion = {
  readonly signalKeys: readonly [string, string];
  readonly score: number;
  readonly reasons: readonly string[];
};

// Per-Signal facts the heuristic reads. The Signal's strong_key plus the few
// enrichment fields that carry textual/structural evidence. Enrichment is optional
// (triage-debt Signals have none) — absence simply weakens the evidence.
export type WeakMatchInput = {
  readonly signal: Signal;
  readonly enrichment?: EnrichmentSummary | null;
};

// --- Tune-later HITL constants -------------------------------------------------
// DEFAULT heuristic, conservative (bias to NOT suggesting). Documented in
// docs/weak-match-heuristic.md; the human reviews/tunes these. All named so the
// later HITL tuner flips them without touching the scoring shape.

// Title-similarity gate: normalized token Jaccard at or above this counts as a
// strong textual match. High by design — uncertain titles must not suggest.
export const TITLE_JACCARD_THRESHOLD = 0.8;

// Score contributions (combined; a suggestion fires only past EMIT_THRESHOLD).
const SCORE_EXCEPTION_TYPE = 0.4; // shared exception class (also a hard gate)
const SCORE_SAME_CULPRIT = 0.5; // exact culprit match — strongest booster
const SCORE_TITLE_JACCARD = 0.4; // title Jaccard ≥ threshold
const SCORE_SAME_TOP_FRAME = 0.2; // same top stacktrace frame (optional)

// A pair is suggested only at or above this combined score. With the gate already
// requiring the exception type, this means: exception type + (culprit OR title).
export const EMIT_THRESHOLD = 0.8;

// --- Text normalisation --------------------------------------------------------
// Lowercase, strip ids/numbers/punctuation, tokenise. Ids/numbers are dropped so
// "TypeError at user 4821" and "TypeError at user 9930" compare on their words.
const ID_LIKE = /\b[0-9a-f]{6,}\b/gi;
const NUMBERS = /\b\d+\b/g;
const PUNCT = /[^\p{L}\p{N}\s]/gu;

const normaliseTokens = (text: string): ReadonlySet<string> => {
  const cleaned = text
    .toLowerCase()
    .replaceAll(ID_LIKE, " ")
    .replaceAll(NUMBERS, " ")
    .replaceAll(PUNCT, " ");
  return new Set(cleaned.split(/\s+/).filter((t) => t.length > 0));
};

const jaccard = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
};

// Leading error class parsed from a title, e.g. "TypeError: x is undefined" →
// "typeerror", "PrismaClientKnownRequestError ..." → the class token. Returns null
// when no exception-class-shaped leading token is present.
const EXCEPTION_TYPE_RE = /^\s*([A-Z][A-Za-z0-9_]*(?:Error|Exception|Warning))\b/;

export const exceptionType = (title: string | null): string | null => {
  if (!title) return null;
  const m = title.match(EXCEPTION_TYPE_RE);
  return m ? m[1].toLowerCase() : null;
};

// --- Per-signal extracted facts ------------------------------------------------
type SignalFacts = {
  readonly key: string;
  readonly title: string;
  readonly exceptionType: string | null;
  readonly culprit: string | null;
  readonly topFrame: string | null;
  readonly tokens: ReadonlySet<string>;
};

const bestTitle = (input: WeakMatchInput): string =>
  input.enrichment?.sentry?.title ??
    input.signal.issues.map((i) => i.title ?? "").find((t) => t.length > 0) ??
    "";

const topStackFrame = (input: WeakMatchInput): string | null => {
  const excerpt = input.enrichment?.stacktraceExcerpt;
  if (!excerpt) return null;
  const first = excerpt.split("\n").map((l) => l.trim()).find((l) => l.length > 0);
  return first ?? null;
};

const factsOf = (input: WeakMatchInput): SignalFacts => {
  const title = bestTitle(input);
  return {
    key: input.signal.strongKey,
    title,
    exceptionType: exceptionType(title),
    culprit: input.enrichment?.sentry?.culprit ?? null,
    topFrame: topStackFrame(input),
    tokens: normaliseTokens(title),
  };
};

// --- Pair scoring --------------------------------------------------------------
type ScoredPair = { readonly score: number; readonly reasons: readonly string[] };

// Score a pair, applying the err-toward-not-merging rules. Returns null when the
// pair must NOT be suggested (the exception-type gate fails, or evidence is too
// thin). The gate is hard: different exception types → never suggest, regardless
// of title similarity, because they are different problems.
const scorePair = (a: SignalFacts, b: SignalFacts): ScoredPair | null => {
  // Hard gate: an exception type must be present AND identical on both sides.
  if (a.exceptionType === null || b.exceptionType === null) return null;
  if (a.exceptionType !== b.exceptionType) return null;

  const reasons: string[] = [`same exception type (${a.exceptionType})`];
  let score = SCORE_EXCEPTION_TYPE;

  const sameCulprit = a.culprit !== null && a.culprit === b.culprit;
  if (sameCulprit) {
    score += SCORE_SAME_CULPRIT;
    reasons.push(`same culprit (${a.culprit})`);
  }

  const titleJaccard = jaccard(a.tokens, b.tokens);
  const strongTitle = titleJaccard >= TITLE_JACCARD_THRESHOLD;
  if (strongTitle) {
    score += SCORE_TITLE_JACCARD;
    reasons.push(`title similarity ${titleJaccard.toFixed(2)} ≥ ${TITLE_JACCARD_THRESHOLD}`);
  }

  const sameTopFrame = a.topFrame !== null && a.topFrame === b.topFrame;
  if (sameTopFrame) {
    score += SCORE_SAME_TOP_FRAME;
    reasons.push("same top stacktrace frame");
  }

  // Require corroboration beyond the gate: culprit OR title. Uncertain → no suggest.
  if (!sameCulprit && !strongTitle) return null;
  if (score < EMIT_THRESHOLD) return null;

  return { score, reasons };
};

// Pure weak-match pass: Signals → suggested merges. No DB, no merge performed.
// Pairs are deduped symmetrically (key sort) and a Signal is never paired with
// itself. Strong-matched Signals already share a strong_key (one Signal), so a
// pair is always two DISTINCT identities — still only a SUGGESTION.
export const suggestMerges = (
  inputs: readonly WeakMatchInput[],
): readonly MergeSuggestion[] => {
  const facts = inputs.map(factsOf);
  const suggestions: MergeSuggestion[] = [];
  for (let i = 0; i < facts.length; i++) {
    for (let j = i + 1; j < facts.length; j++) {
      const a = facts[i];
      const b = facts[j];
      if (a.key === b.key) continue;
      const scored = scorePair(a, b);
      if (!scored) continue;
      const signalKeys: readonly [string, string] = a.key < b.key
        ? [a.key, b.key]
        : [b.key, a.key];
      suggestions.push({ signalKeys, score: scored.score, reasons: scored.reasons });
    }
  }
  return suggestions.sort((x, y) =>
    y.score - x.score || x.signalKeys[0].localeCompare(y.signalKeys[0])
  );
};
