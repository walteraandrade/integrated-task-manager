import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { defaultPassDeps, type PassDeps, runPass } from "./orchestrator.ts";

const setup = async () => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  return db;
};

// enrich dep that counts calls and lets the test mark some keys "skipped".
const trackingDeps = (
  skippedKeys: ReadonlySet<string>,
  onEnrich?: (signal?: AbortSignal) => void,
): PassDeps & { calls: () => string[] } => {
  const calls: string[] = [];
  return {
    ...defaultPassDeps,
    ingest: () => Promise.resolve(undefined),
    enrich: (_db, _cfg, key, signal) => {
      calls.push(key);
      onEnrich?.(signal);
      const skipped = skippedKeys.has(key);
      return Promise.resolve({ enriched: !skipped, skipped });
    },
    propose: () => undefined,
    detectRegression: () => false,
    calls: () => calls,
  };
};

Deno.test("runPass: reports enriched/skipped counts split by the enrich outcome", async () => {
  const db = await setup();
  const items = (await import("../signal/store.ts")).listTriageItems(db);
  const skip = new Set([items[0].signalId]);
  const deps = trackingDeps(skip);

  const { pass } = await runPass(db, loadConfig({ get: () => undefined }), deps);
  const summary = JSON.parse(pass.summary!) as {
    enriched: number;
    skipped: number;
    signals: number;
  };
  assertEquals(summary.signals, items.length);
  assertEquals(summary.skipped, 1);
  assertEquals(summary.enriched, items.length - 1);
  assert(typeof (JSON.parse(pass.summary!) as { elapsedMs: number }).elapsedMs === "number");
  db.close();
});

Deno.test("runPass: reports progress n/total via the controls callback", async () => {
  const db = await setup();
  const items = (await import("../signal/store.ts")).listTriageItems(db);
  const seen: { enriched: number; skipped: number; total: number }[] = [];
  const deps = trackingDeps(new Set());

  await runPass(db, loadConfig({ get: () => undefined }), deps, {
    progress: (p) => seen.push(p),
  });

  assert(seen.length >= items.length);
  const last = seen[seen.length - 1];
  assertEquals(last.total, items.length);
  assertEquals(last.enriched + last.skipped, items.length);
  db.close();
});

Deno.test("runPass: enrichment runs with bounded concurrency, not strictly serial", async () => {
  const db = await setup();
  let active = 0;
  let peak = 0;
  const deps: PassDeps = {
    ...defaultPassDeps,
    ingest: () => Promise.resolve(undefined),
    enrich: async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { enriched: true, skipped: false };
    },
    propose: () => undefined,
    detectRegression: () => false,
  };

  const cfg = loadConfig({ get: (k) => (k === "ITM_PASS_CONCURRENCY" ? "3" : undefined) });
  await runPass(db, cfg, deps);
  assert(peak > 1, `expected parallel enrichment, peak was ${peak}`);
  db.close();
});

Deno.test("runPass: a cancelled Pass stops early and does not advance the watermark", async () => {
  const db = await setup();
  const ac = new AbortController();
  const deps: PassDeps = {
    ...defaultPassDeps,
    ingest: () => Promise.resolve(undefined),
    enrich: (_db, _cfg, _key, signal) => {
      ac.abort();
      return Promise.resolve({ enriched: signal?.aborted ? false : true, skipped: false });
    },
    propose: () => undefined,
    detectRegression: () => false,
  };

  const { pass } = await runPass(
    db,
    loadConfig({ get: (k) => (k === "ITM_PASS_CONCURRENCY" ? "1" : undefined) }),
    deps,
    { signal: ac.signal },
  );

  assertEquals(pass.status, "failed");
  assertEquals(pass.error, "cancelled");
  assertEquals((await import("./watermark.ts")).readLastPass(db), null);
  db.close();
});
