import type { IssueDraft } from "../linear/port.ts";
import type { DraftInput, DraftResult, IssueDrafter } from "./drafter.ts";
import { claudeJson } from "./claude-cli.ts";
import { createStubDrafter } from "./stub-drafter.ts";

// Issue drafting via the Claude Code CLI (ADR 0007). PURE reasoning — NO MCP tools.
// Per ADR 0004 this DRAFTS the Linear Issue(s) from a manually-captured request.

const DRAFT_SYSTEM = [
  "You are the task manager's issue drafter. The lead has manually captured an",
  "external request (e.g. 'rotate the prod DB password'). Turn it into Linear",
  "Issue draft(s): a concise imperative title and a short actionable description.",
  "If scope is 'trivial', return exactly ONE draft. If scope is 'larger', break",
  "the request into SEVERAL focused issues (one self-contained unit of work each).",
  "Respond with ONLY a JSON array of {\"title\":string,\"body\":string}. No prose.",
].join(" ");

const buildDraftPrompt = (input: DraftInput): string =>
  [
    `Scope: ${input.scope}`,
    "",
    "Captured request:",
    input.requestText.trim(),
  ].join("\n");

export const parseDrafts = (result: unknown): readonly IssueDraft[] => {
  if (!Array.isArray(result)) return [];
  return result
    .map((d): IssueDraft | null => {
      const r = d as { title?: unknown; body?: unknown };
      if (typeof r.title !== "string") return null;
      return { title: r.title, body: typeof r.body === "string" ? r.body : "" };
    })
    .filter((d): d is IssueDraft => d !== null);
};

export const createClaudeDrafter = (): IssueDrafter => {
  const fallback = createStubDrafter();
  return {
    draft: async (input: DraftInput): Promise<DraftResult> => {
      let drafts: readonly IssueDraft[] = [];
      try {
        drafts = parseDrafts(await claudeJson(buildDraftPrompt(input), { systemPrompt: DRAFT_SYSTEM }));
      } catch {
        drafts = [];
      }
      // Never produce zero issues from a capture: fall back to the deterministic drafter.
      if (drafts.length === 0) return fallback.draft(input);
      return { drafts, draftedBy: "claude" };
    },
  };
};
