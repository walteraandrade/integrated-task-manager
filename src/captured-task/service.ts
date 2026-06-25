import type { Db } from "../db/index.ts";
import type { LinearPort } from "../linear/port.ts";
import type { CaptureScope, IssueDrafter } from "../agent/drafter.ts";
import { insertCapturedTask } from "./store.ts";
import type { CapturedTask } from "./store.ts";

// The request-stream capture flow (S11). The lead manually captures an external
// request as free text and indicates scope; Claude DRAFTS the resulting Linear
// Issue(s) (ADR 0004 — no chat ingestion). Trivial → ONE issue, created AND closed
// at once ("did it, recording it"). Larger → graduates into SEVERAL Linear Issues.
// Captured Tasks are tracked, NOT triaged: this path NEVER calls the Signal
// Resolver or Verdict Engine, so the rows carry no Signal and no Verdict.

export type CaptureRequest = {
  readonly text: string;
  readonly scope: CaptureScope;
};

export type CaptureResult = {
  readonly captureId: string;
  readonly scope: CaptureScope;
  readonly draftedBy: "claude" | "stub";
  readonly tasks: readonly CapturedTask[];
};

export const capture = async (
  db: Db,
  port: LinearPort,
  drafter: IssueDrafter,
  request: CaptureRequest,
): Promise<CaptureResult> => {
  const text = request.text.trim();
  if (text.length === 0) {
    throw new Error("capture requires non-empty request text");
  }

  const { drafts, draftedBy } = await drafter.draft({ requestText: text, scope: request.scope });
  const captureId = crypto.randomUUID();
  const tasks: CapturedTask[] = [];

  for (const draft of drafts) {
    const { issueId, identifier } = await port.createIssue(draft);
    // Trivial → close at once. Larger → leave open (graduated into the stream).
    if (request.scope === "trivial") {
      await port.closeIssue(issueId);
    }
    const task = insertCapturedTask(db, {
      id: crypto.randomUUID(),
      captureId,
      linearIssueId: issueId,
      identifier,
      title: draft.title,
      body: draft.body,
      status: request.scope === "trivial" ? "closed" : "open",
      requestText: text,
      draftedBy,
    });
    tasks.push(task);
  }

  return { captureId, scope: request.scope, draftedBy, tasks };
};
