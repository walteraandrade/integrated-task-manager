import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { serveStatic } from "./static.ts";

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

// Future slices register their routes under /api here (digest, passes, verdicts...).
const handleApi = (_db: Db, pathname: string): Response =>
  json({ error: "not_found", path: pathname }, 404);

const handler = (config: Config, db: Db) => (req: Request): Response | Promise<Response> => {
  const { pathname } = new URL(req.url);

  if (pathname === "/health") return json({ status: "ok" });
  if (pathname === "/api" || pathname.startsWith("/api/")) return handleApi(db, pathname);

  return serveStatic(config.webDir, pathname);
};

export const startServer = (config: Config, db: Db): Deno.HttpServer =>
  Deno.serve({ port: config.port, hostname: config.hostname }, handler(config, db));
