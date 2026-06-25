import { assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import { createJobs } from "../jobs/tracker.ts";
import { handleApi } from "./server.ts";

const env = (overrides: Record<string, string> = {}) => ({
  get: (key: string) => overrides[key] ?? (key === "ITM_AGENT" ? "stub" : undefined),
});

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  const config = loadConfig(env());
  return { db, config, jobs: createJobs() };
};

const post = (path: string) => new Request(`http://x${path}`, { method: "POST" });
const get = (path: string) => new Request(`http://x${path}`, { method: "GET" });

const settle = async (job: { status: () => { state: string } }) => {
  for (let i = 0; i < 100 && job.status().state === "running"; i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
};

Deno.test("POST /api/ingest returns 202 started and runs in background", async () => {
  const { db, config, jobs } = setup();
  const res = await handleApi(config, db, jobs, post("/api/ingest"), "/api/ingest");
  assertEquals(res.status, 202);
  const body = await res.json();
  assertEquals(body.status, "started");
  assertEquals(body.job.state, "running");
  await settle(jobs.ingest);
  db.close();
});

Deno.test("POST /api/pass returns 202 started", async () => {
  const { db, config, jobs } = setup();
  const res = await handleApi(config, db, jobs, post("/api/pass"), "/api/pass");
  assertEquals(res.status, 202);
  const body = await res.json();
  assertEquals(body.status, "started");
  await settle(jobs.pass);
  db.close();
});

Deno.test("POST /api/ingest while running does not start a duplicate run", async () => {
  const { db, config, jobs } = setup();
  // Occupy the ingest job with a never-resolving run so the route hits the
  // single-flight path deterministically.
  let resolve!: () => void;
  const gate = new Promise<void>((r) => (resolve = r));
  jobs.ingest.trigger(() => gate);

  const res = await handleApi(config, db, jobs, post("/api/ingest"), "/api/ingest");
  assertEquals(res.status, 202);
  const body = await res.json();
  assertEquals(body.status, "running");
  assertEquals(body.job.state, "running");

  resolve();
  db.close();
});

Deno.test("GET /api/jobs reports both job states", async () => {
  const { db, config, jobs } = setup();
  const res = await handleApi(config, db, jobs, get("/api/jobs"), "/api/jobs");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ingest.state, "idle");
  assertEquals(body.pass.state, "idle");
  db.close();
});

Deno.test("GET /api/digest exposes jobs field for polling", async () => {
  const { db, config, jobs } = setup();
  const res = await handleApi(config, db, jobs, get("/api/digest"), "/api/digest");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.jobs.ingest.state, "idle");
  assertEquals(body.jobs.pass.state, "idle");
  db.close();
});
