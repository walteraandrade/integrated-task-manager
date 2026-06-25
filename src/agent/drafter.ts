import type { IssueDraft } from "../linear/port.ts";

// The lead's free-text external request, plus the scope they indicated. The lead
// is in control of trivial-vs-larger: `scope` is the lead's call. "trivial" → one
// Linear Issue (created and closed at once); "larger" → the drafter graduates the
// request into SEVERAL Linear Issues (a breakdown). The drafter MAY still propose
// a breakdown when asked, but it never overrides the lead's scope.
export type CaptureScope = "trivial" | "larger";

export type DraftInput = {
  readonly requestText: string;
  readonly scope: CaptureScope;
};

export type DraftResult = {
  // 1 draft for a trivial task; several for a larger one (the graduation).
  readonly drafts: readonly IssueDraft[];
  readonly draftedBy: "claude" | "stub";
};

// Claude's role per ADR 0004: NOT watching a chat firehose, but DRAFTING the
// resulting Linear Issue(s) from a manually-captured request. The stub gives a
// deterministic draft so capture works with zero creds; the real impl drives the
// embedded agent. Same selection rule as the root-cause analyzer (stub default
// when ANTHROPIC_API_KEY is absent).
export type IssueDrafter = {
  readonly draft: (input: DraftInput) => Promise<DraftResult>;
};
