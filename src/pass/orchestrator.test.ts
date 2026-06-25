import { assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { defaultPassDeps, type PassDeps, runPass } from "./orchestrator.ts";
import { readLastPass } from "./watermark.ts";

const config = loadConfig({ get: () => undefined });

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

// Real ingest via the fixture port; real enrich/propose. Exercises the full
// ingest → resolve → enrich → propose → change-detect sequence.
const fixtureDeps: PassDeps = {
  ingest: (db) => runIngest(db, createFixtureLinearPort()),
  enrich: (db, cfg, key, signal) =>
    import("../enrichment/service.ts").then(async (m) => {
      const outcome = await m.enrichSignalDetailed(db, cfg, key, signal);
      return { enriched: outcome !== undefined, skipped: outcome?.skipped ?? false };
    }),
  propose: (db, key) => import("../verdict/service.ts").then((m) => m.proposeVerdict(db, key)),
  detectRegression: defaultPassDeps.detectRegression,
};

Deno.test("runPass advances last_pass on success", async () => {
  const db = setup();
  assertEquals(readLastPass(db), null);

  const { pass } = await runPass(db, config, fixtureDeps);
  assertEquals(pass.status, "success");
  assertEquals(readLastPass(db), pass.finishedAt);
  db.close();
});

Deno.test("a failed Pass does NOT advance last_pass", async () => {
  const db = setup();
  const failing: PassDeps = {
    ingest: () => Promise.reject(new Error("ingest boom")),
    enrich: () => Promise.resolve({ enriched: false, skipped: false }),
    propose: () => undefined,
    detectRegression: () => false,
  };

  const { pass } = await runPass(db, config, failing);
  assertEquals(pass.status, "failed");
  assertEquals(pass.error, "ingest boom");
  assertEquals(readLastPass(db), null);
  db.close();
});

Deno.test("a failed step mid-Pass leaves the watermark stale for retry", async () => {
  const db = setup();
  const failingEnrich: PassDeps = {
    ingest: (d) => runIngest(d, createFixtureLinearPort()),
    enrich: () => Promise.reject(new Error("enrich boom")),
    propose: () => undefined,
    detectRegression: () => false,
  };

  const { pass } = await runPass(db, config, failingEnrich);
  assertEquals(pass.status, "failed");
  assertEquals(readLastPass(db), null);
  db.close();
});

Deno.test("a Pass is idempotent: running twice does not duplicate overlay rows", async () => {
  const db = setup();
  await runPass(db, config, fixtureDeps);
  const after1 = (db.prepare("SELECT COUNT(*) AS n FROM overlay_issue").get() as { n: number }).n;
  await runPass(db, config, fixtureDeps);
  const after2 = (db.prepare("SELECT COUNT(*) AS n FROM overlay_issue").get() as { n: number }).n;
  assertEquals(after2, after1);
  db.close();
});

Deno.test("a Pass NEVER writes back to Linear (no write-back markers created)", async () => {
  const db = setup();
  await runPass(db, config, fixtureDeps);
  const markers = (db.prepare("SELECT COUNT(*) AS n FROM writeback").get() as { n: number }).n;
  assertEquals(markers, 0);
  db.close();
});
