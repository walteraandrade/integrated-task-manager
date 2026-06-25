import type { IssueDraft } from "../linear/port.ts";
import type { DraftInput, DraftResult, IssueDrafter } from "./drafter.ts";

const firstSentence = (text: string): string => {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const stop = trimmed.search(/[.!?](\s|$)/);
  const head = stop === -1 ? trimmed : trimmed.slice(0, stop);
  return head.length > 80 ? `${head.slice(0, 77)}…` : head;
};

const titleCase = (text: string): string =>
  text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);

// A deterministic breakdown for a "larger" request: split on connectives the lead
// tends to use when describing multi-step work ("and then", "and", ";", newlines).
// Keeps it simple and predictable — the real drafter does the smart split.
const splitLarger = (text: string): readonly string[] => {
  const parts = text
    .split(/\n+|;|\band then\b|\bthen\b|\band also\b|\band\b/i)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length > 1 ? parts : [text.trim()];
};

const toDraft = (requestText: string, part: string): IssueDraft => ({
  title: titleCase(firstSentence(part)),
  body: [
    "Captured request (manual — ADR 0004; no chat ingestion).",
    "",
    `Request: ${requestText.trim()}`,
    "",
    `This issue: ${part.trim()}`,
    "",
    "Drafted deterministically (no Anthropic API key — stub).",
  ].join("\n"),
});

export const createStubDrafter = (): IssueDrafter => ({
  draft: (input: DraftInput): Promise<DraftResult> => {
    const parts = input.scope === "larger" ? splitLarger(input.requestText) : [input.requestText];
    const drafts = parts.map((part) => toDraft(input.requestText, part));
    return Promise.resolve({ drafts, draftedBy: "stub" });
  },
});
