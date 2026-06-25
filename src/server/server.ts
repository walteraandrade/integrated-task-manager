import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { selectLinearPort } from "../linear/index.ts";
import { runIngest } from "../overlay/ingest.ts";
import { listTriageItems } from "../signal/store.ts";
import { serveStatic } from "./static.ts";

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
    return json({ triageItems: listTriageItems(db) });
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
