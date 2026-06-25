import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { runIngest } from "../overlay/ingest.ts";
import { listTriageItems } from "../signal/store.ts";
import {
  confirmMergeSuggestion,
  dismissMergeSuggestion,
  listMergeSuggestions,
} from "../signal/merge-store.ts";
import { enrichSignal } from "../enrichment/service.ts";
import { listEnrichments } from "../enrichment/store.ts";
import { confirmBatch, confirmOne, overrideOne, proposeVerdict } from "../verdict/service.ts";
import { assignOwner } from "../owner/service.ts";
import { listVerdicts } from "../verdict/store.ts";
import { VERDICTS } from "../verdict/engine.ts";
import type { Verdict } from "../verdict/engine.ts";
import { listMarkers, writeBackSignal } from "../writeback/writeback.ts";
import { runPass } from "../pass/orchestrator.ts";
import { latestPass } from "../pass/store.ts";
import { buildDigest } from "../digest/service.ts";
import { selectIssueDrafter } from "../agent/index.ts";
import { capture } from "../captured-task/service.ts";
import { closeCapturedTask, getCapturedTask, listCapturedTasks } from "../captured-task/store.ts";
import { type ChatRequest, streamChat } from "../chat/service.ts";
import type { ChatMessage } from "../agent/index.ts";
import { createJobs, type Jobs } from "../jobs/tracker.ts";
import { serveStatic } from "./static.ts";

const MERGE_CONFIRM_RE = /^\/api\/merge-suggestions\/(\d+)\/confirm$/;
const MERGE_DISMISS_RE = /^\/api\/merge-suggestions\/(\d+)\/dismiss$/;
const ENRICH_RE = /^\/api\/triage-items\/([^/]+)\/enrich$/;
const PROPOSE_RE = /^\/api\/triage-items\/([^/]+)\/propose$/;
const CONFIRM_RE = /^\/api\/triage-items\/([^/]+)\/confirm$/;
const VERDICT_RE = /^\/api\/triage-items\/([^/]+)\/verdict$/;
const WRITEBACK_RE = /^\/api\/triage-items\/([^/]+)\/writeback$/;
const OWNER_RE = /^\/api\/triage-items\/([^/]+)\/owner$/;
const CAPTURED_CLOSE_RE = /^\/api\/captured-tasks\/([^/]+)\/close$/;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

const parseChatBody = (body: unknown): ChatRequest | null => {
  const b = body as { signalKey?: unknown; messages?: unknown } | null;
  if (!b || typeof b.signalKey !== "string" || !Array.isArray(b.messages)) return null;
  const messages = b.messages
    .map((m): ChatMessage | null => {
      const r = m as { role?: unknown; content?: unknown };
      if ((r.role !== "user" && r.role !== "assistant") || typeof r.content !== "string") {
        return null;
      }
      return { role: r.role, content: r.content };
    })
    .filter((m): m is ChatMessage => m !== null);
  return { signalKey: b.signalKey, messages };
};

// SSE stream of ChatEvents from the embedded agent. One `data:` line per event;
// the client parses the JSON. Credentials stay host-side — the request carries
// only the Signal id + messages.
const sse = (events: AsyncIterable<unknown>): Response => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of events) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "error", message })}\n\n`),
        );
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      "connection": "keep-alive",
    },
  });
};

// Future slices register their routes under /api here (passes, verdicts...).
// Exported so route tests can exercise it without spawning an HTTP server.
export const handleApi = async (
  config: Config,
  db: Db,
  jobs: Jobs,
  req: Request,
  pathname: string,
): Promise<Response> => {
  // S13: agent-backed triggers are non-blocking. The work runs in the background
  // (single-flight via the job tracker); the request returns immediately. A
  // second trigger while running returns the current status, not a duplicate run.
  // Failures/timeouts are recorded as a job error and leave the watermark stale —
  // they never crash the server or surface as an uncaught 500.
  if (pathname === "/api/ingest" && req.method === "POST") {
    const { started, status } = jobs.ingest.trigger(() => runIngest(db, selectLinearPort(config)));
    return json({ status: started ? "started" : status.state, job: status }, 202);
  }

  if (pathname === "/api/pass" && req.method === "POST") {
    const { started, status } = jobs.pass.trigger(({ signal, progress }) =>
      runPass(db, config, undefined, { signal, progress })
    );
    return json({ status: started ? "started" : status.state, job: status }, 202);
  }

  // S16: cancel an in-flight Pass — SIGTERMs the in-flight `claude -p` and stops
  // dispatching further Signals; the watermark is left stale (retried next run).
  if (pathname === "/api/pass/cancel" && req.method === "POST") {
    const cancelled = jobs.pass.cancel();
    return json({ cancelled, job: jobs.pass.status() }, cancelled ? 202 : 409);
  }

  if (pathname === "/api/jobs" && req.method === "GET") {
    return json({ ingest: jobs.ingest.status(), pass: jobs.pass.status() });
  }

  if (pathname === "/api/digest" && req.method === "GET") {
    const enrichments = listEnrichments(db);
    const verdicts = listVerdicts(db);
    const triageItems = listTriageItems(db).map((item) => ({
      ...item,
      enrichment: enrichments.get(item.signalId) ?? null,
      verdict: verdicts.get(item.signalId) ?? null,
      writeBack: listMarkers(db, item.signalId),
    }));
    const digest = buildDigest(db, config);
    return json({
      digest,
      triageItems,
      lastPass: latestPass(db) ?? null,
      jobs: { ingest: jobs.ingest.status(), pass: jobs.pass.status() },
    });
  }

  if (pathname === "/api/merge-suggestions" && req.method === "GET") {
    return json({ suggestions: listMergeSuggestions(db, "pending") });
  }

  // Deep-dive chat (S12). Streams the SAME embedded agent the Pass uses, seeded
  // with the selected Triage Item's enrichment context. MCP host-side; the client
  // sends only the Signal id + messages — never credentials (read from env).
  if (pathname === "/api/chat" && req.method === "POST") {
    const request = parseChatBody(await req.json().catch(() => null));
    if (!request) return json({ error: "signalKey and messages[] required" }, 400);
    const events = streamChat(db, config, request);
    if (!events) return json({ error: "signal_not_found", signalKey: request.signalKey }, 404);
    return sse(events);
  }

  // Request stream (S11). Capture a manual external request → Claude drafts the
  // Linear Issue(s) → create (and close at once when trivial). No Signal/Verdict.
  if (pathname === "/api/captured-tasks" && req.method === "GET") {
    return json({ capturedTasks: listCapturedTasks(db) });
  }

  if (pathname === "/api/captured-tasks" && req.method === "POST") {
    const body = await req.json().catch(() => null) as
      | { text?: string; scope?: string }
      | null;
    const text = body?.text;
    const scope = body?.scope;
    if (typeof text !== "string" || text.trim().length === 0) {
      return json({ error: "text required" }, 400);
    }
    if (scope !== "trivial" && scope !== "larger") {
      return json({ error: "scope must be 'trivial' or 'larger'" }, 400);
    }
    const result = await capture(db, selectLinearPort(config), selectIssueDrafter(config), {
      text,
      scope,
    });
    return json(result, 201);
  }

  // Lead clears an aging/open Captured Task: closes the Linear Issue + the row.
  const capturedCloseMatch = pathname.match(CAPTURED_CLOSE_RE);
  if (capturedCloseMatch && req.method === "POST") {
    const id = decodeURIComponent(capturedCloseMatch[1]);
    const task = getCapturedTask(db, id);
    if (!task) return json({ error: "captured_task_not_found", id }, 404);
    if (task.status === "open") {
      await selectLinearPort(config).closeIssue(task.linearIssueId);
    }
    return json(closeCapturedTask(db, id));
  }

  // HITL confirm: collapse the two Signals into one Triage Item. Local only — the
  // surviving Signal's verdict still gates any Linear write-back (no write here).
  const mergeConfirmMatch = pathname.match(MERGE_CONFIRM_RE);
  if (mergeConfirmMatch && req.method === "POST") {
    const outcome = confirmMergeSuggestion(db, Number(mergeConfirmMatch[1]));
    if (!outcome) return json({ error: "suggestion_not_found" }, 404);
    return json(outcome);
  }

  const mergeDismissMatch = pathname.match(MERGE_DISMISS_RE);
  if (mergeDismissMatch && req.method === "POST") {
    const dismissed = dismissMergeSuggestion(db, Number(mergeDismissMatch[1]));
    if (!dismissed) return json({ error: "suggestion_not_found" }, 404);
    return json(dismissed);
  }

  if (pathname === "/api/triage-items/confirm" && req.method === "POST") {
    const body = await req.json().catch(() => null) as { signalKeys?: string[] } | null;
    if (!body || !Array.isArray(body.signalKeys)) {
      return json({ error: "signalKeys array required" }, 400);
    }
    const result = confirmBatch(db, body.signalKeys);
    const port = selectLinearPort(config);
    const writeBacks = [];
    for (const key of result.confirmed) {
      writeBacks.push(await writeBackSignal(db, port, key));
    }
    return json({ ...result, writeBacks });
  }

  const enrichMatch = pathname.match(ENRICH_RE);
  if (enrichMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(enrichMatch[1]);
    const summary = await enrichSignal(db, config, signalKey);
    if (!summary) return json({ error: "signal_not_found", signalKey }, 404);
    return json(summary);
  }

  const proposeMatch = pathname.match(PROPOSE_RE);
  if (proposeMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(proposeMatch[1]);
    const verdict = proposeVerdict(db, signalKey);
    if (!verdict) return json({ error: "not_proposable", signalKey }, 404);
    return json(verdict);
  }

  const confirmMatch = pathname.match(CONFIRM_RE);
  if (confirmMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(confirmMatch[1]);
    const verdict = confirmOne(db, signalKey);
    if (!verdict) return json({ error: "no_verdict", signalKey }, 404);
    const writeBack = await writeBackSignal(db, selectLinearPort(config), signalKey);
    return json({ ...verdict, writeBack: writeBack ?? null });
  }

  // Lead-only manual override: set any of the 6 verdicts as a human-authored
  // PROPOSED re-triage (resets any prior confirm to proposed). NO write-back
  // here — the lead still Confirms, keeping proposed→confirmed the single gate
  // to Linear. "duplicate" / non-taxonomy verdicts → 400.
  const verdictMatch = pathname.match(VERDICT_RE);
  if (verdictMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(verdictMatch[1]);
    const body = await req.json().catch(() => null) as
      | { verdict?: unknown; rationale?: unknown }
      | null;
    const verdict = body?.verdict;
    if (
      typeof verdict !== "string" ||
      verdict === "duplicate" ||
      !(VERDICTS as readonly string[]).includes(verdict)
    ) {
      return json({ error: "invalid_verdict", allowed: VERDICTS }, 400);
    }
    const rationale = typeof body?.rationale === "string" ? body.rationale : undefined;
    const result = overrideOne(db, signalKey, verdict as Verdict, rationale);
    if (!result) return json({ error: "signal_not_found", signalKey }, 404);
    return json(result);
  }

  // Lead-only: set/change/clear the Owner of an actionable item. Maps to the
  // Linear assignee on write-back. NOT a re-triage — never touches the verdict.
  const ownerMatch = pathname.match(OWNER_RE);
  if (ownerMatch && (req.method === "PUT" || req.method === "POST")) {
    const signalKey = decodeURIComponent(ownerMatch[1]);
    const body = await req.json().catch(() => null) as { owner?: string | null } | null;
    if (!body || !("owner" in body)) {
      return json({ error: "owner field required (string or null)" }, 400);
    }
    const owner = body.owner === null ? null : String(body.owner);
    const result = await assignOwner(db, config, signalKey, owner);
    if (!result.ok) {
      return json(result, result.reason === "signal_not_found" ? 404 : 409);
    }
    return json(result);
  }

  const writeBackMatch = pathname.match(WRITEBACK_RE);
  if (writeBackMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(writeBackMatch[1]);
    const receipt = await writeBackSignal(db, selectLinearPort(config), signalKey);
    if (!receipt) return json({ error: "no_verdict", signalKey }, 404);
    return json(receipt);
  }

  return json({ error: "not_found", path: pathname }, 404);
};

const handler =
  (config: Config, db: Db, jobs: Jobs) => (req: Request): Response | Promise<Response> => {
    const { pathname } = new URL(req.url);

    if (pathname === "/health") return json({ status: "ok" });
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return handleApi(config, db, jobs, req, pathname);
    }

    return serveStatic(config.webDir, pathname);
  };

export const startServer = (config: Config, db: Db, jobs: Jobs = createJobs()): Deno.HttpServer =>
  Deno.serve({ port: config.port, hostname: config.hostname }, handler(config, db, jobs));
