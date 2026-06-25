import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { runIngest } from "../overlay/ingest.ts";
import { listTriageItems } from "../signal/store.ts";
import { enrichSignal } from "../enrichment/service.ts";
import { listEnrichments } from "../enrichment/store.ts";
import { serveStatic } from "./static.ts";

const ENRICH_RE = /^\/api\/triage-items\/([^/]+)\/enrich$/;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

// Future slices register their routes under /api here (passes, verdicts...).
const handleApi = async (
  config: Config,
  db: Db,
  req: Request,
  pathname: string,
): Promise<Response> => {
  if (pathname === "/api/ingest" && req.method === "POST") {
    const summary = await runIngest(db, selectLinearPort(config));
    return json(summary);
  }

  if (pathname === "/api/digest" && req.method === "GET") {
    const enrichments = listEnrichments(db);
    const triageItems = listTriageItems(db).map((item) => ({
      ...item,
      enrichment: enrichments.get(item.signalId) ?? null,
    }));
    return json({ triageItems });
  }

  const enrichMatch = pathname.match(ENRICH_RE);
  if (enrichMatch && req.method === "POST") {
    const signalKey = decodeURIComponent(enrichMatch[1]);
    const summary = await enrichSignal(db, config, signalKey);
    if (!summary) return json({ error: "signal_not_found", signalKey }, 404);
    return json(summary);
  }

  return json({ error: "not_found", path: pathname }, 404);
};

const handler = (config: Config, db: Db) => (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);

  if (pathname === "/health") return json({ status: "ok" });
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return handleApi(config, db, req, pathname);
  }

  return serveStatic(config.webDir, pathname);
};

export const startServer = (config: Config, db: Db): Deno.HttpServer =>
  Deno.serve({ port: config.port, hostname: config.hostname }, handler(config, db));
