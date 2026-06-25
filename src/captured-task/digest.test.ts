import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { createStubDrafter } from "../agent/stub-drafter.ts";
import { capture } from "./service.ts";
import { buildDigest } from "../digest/service.ts";

const envWith = (overrides: Record<string, string>) =>
  loadConfig({ get: (k: string) => overrides[k] });

Deno.test("digest: aging Captured Task surfaces in going-stale ONLY", async () => {
  const db = openDb(":memory:");
  migrate(db);
  const port = createFixtureLinearPort();
  const config = envWith({ CAPTURED_TASK_AGING_HOURS: "72" });

  const result = await capture(db, port, createStubDrafter(), {
    text: "Audit IAM roles",
    scope: "larger",
  });
  const aged = result.tasks[0];
  db.prepare(
    `UPDATE captured_task SET created_at = ?, last_touched_at = ? WHERE id = ?`,
  ).run("2026-06-01T00:00:00.000Z", "2026-06-01T00:00:00.000Z", aged.id);

  const digest = buildDigest(db, config);
  const blocks = new Map(digest.blocks.map((b) => [b.key, b]));

  const goingStale = blocks.get("going-stale")!;
  const aging = goingStale.entries.filter((e) => e.reason === "aging-captured-task");
  assertEquals(aging.length, 1);
  assertEquals(aging[0].signalId, `captured:${aged.id}`);
  assert(aging[0].detail.includes("captured task aging"));

  // Appears in NO other block.
  assertEquals(
    blocks.get("needs-decision")!.entries.filter((e) => e.reason === "aging-captured-task").length,
    0,
  );
  assertEquals(
    blocks.get("changed")!.entries.filter((e) => e.reason === "aging-captured-task").length,
    0,
  );
  db.close();
});

Deno.test("digest: a fresh (non-aging) Captured Task does NOT appear", async () => {
  const db = openDb(":memory:");
  migrate(db);
  const config = envWith({ CAPTURED_TASK_AGING_HOURS: "72" });

  await capture(db, createFixtureLinearPort(), createStubDrafter(), {
    text: "Tidy the README",
    scope: "larger",
  });

  const digest = buildDigest(db, config);
  const goingStale = digest.blocks.find((b) => b.key === "going-stale")!;
  assertEquals(
    goingStale.entries.filter((e) => e.reason === "aging-captured-task").length,
    0,
  );
  db.close();
});
