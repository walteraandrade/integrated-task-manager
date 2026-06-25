import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { createStubDrafter } from "../agent/stub-drafter.ts";
import { capture } from "./service.ts";
import {
  getCapturedTask,
  listAgingCapturedTasks,
  listCapturedTasks,
  listOpenCapturedTasks,
} from "./store.ts";
import type { Db } from "../db/index.ts";

const setup = (): Db => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

const drafter = createStubDrafter();

Deno.test("capture: drafts a Linear Issue and creates it via the port", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  const result = await capture(db, port, drafter, {
    text: "Rotate the prod DB password",
    scope: "trivial",
  });

  assertEquals(port.creates().length, 1);
  assertEquals(result.draftedBy, "stub");
  assert(port.creates()[0].title.length > 0);
  assert(port.creates()[0].body.includes("Rotate the prod DB password"));
  db.close();
});

Deno.test("capture: trivial → created AND closed at once", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  const result = await capture(db, port, drafter, {
    text: "Bump the staging memory limit",
    scope: "trivial",
  });

  assertEquals(port.creates().length, 1);
  assertEquals(port.closes().length, 1);
  assertEquals(port.closes()[0], port.creates()[0].issueId);
  assertEquals(result.tasks[0].status, "closed");
  assert(result.tasks[0].closedAt !== null);
  db.close();
});

Deno.test("capture: larger → graduates into several Linear Issues", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  const result = await capture(db, port, drafter, {
    text: "Set up the new tenant and then seed demo data and notify the customer",
    scope: "larger",
  });

  assert(port.creates().length >= 2, `expected >= 2 creates, got ${port.creates().length}`);
  assertEquals(port.closes().length, 0);
  assertEquals(result.tasks.length, port.creates().length);
  for (const task of result.tasks) {
    assertEquals(task.status, "open");
  }
  // All graduated issues share one capture id.
  assertEquals(new Set(result.tasks.map((t) => t.captureId)).size, 1);
  db.close();
});

Deno.test("capture: Captured Task carries NO Signal and NO Verdict", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  await capture(db, port, drafter, { text: "Archive the old logs bucket", scope: "trivial" });

  // The capture path never touches the triage tables.
  const signals = db.prepare(`SELECT COUNT(*) AS n FROM signal`).get() as { n: number };
  const verdicts = db.prepare(`SELECT COUNT(*) AS n FROM verdict`).get() as { n: number };
  const enrich = db.prepare(`SELECT COUNT(*) AS n FROM enrichment`).get() as { n: number };
  assertEquals(signals.n, 0);
  assertEquals(verdicts.n, 0);
  assertEquals(enrich.n, 0);

  // Staleness IS tracked, with no verdict column anywhere on the row.
  const task = listCapturedTasks(db)[0];
  assert(task.createdAt.length > 0);
  assert(task.lastTouchedAt.length > 0);
  assert(!("verdict" in task));
  assert(!("signalId" in task));
  db.close();
});

Deno.test("capture: aging filter surfaces only OPEN tasks past the threshold", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  const larger = await capture(db, port, drafter, {
    text: "Migrate the billing service and then cut over DNS",
    scope: "larger",
  });
  // Backdate one open task so it is "aging".
  const aged = larger.tasks[0];
  db.prepare(
    `UPDATE captured_task SET created_at = ?, last_touched_at = ? WHERE id = ?`,
  ).run("2026-06-01T00:00:00.000Z", "2026-06-01T00:00:00.000Z", aged.id);

  // A closed (trivial) task never ages.
  await capture(db, port, drafter, { text: "Restart the worker", scope: "trivial" });

  const aging = listAgingCapturedTasks(db, 72, "2026-06-25T00:00:00.000Z");
  assertEquals(aging.length, 1);
  assertEquals(aging[0].id, aged.id);
  assertEquals(getCapturedTask(db, aged.id)!.status, "open");
  assert(listOpenCapturedTasks(db).every((t) => t.status === "open"));
  db.close();
});

Deno.test("capture: empty request text is rejected", async () => {
  const db = setup();
  const port = createFixtureLinearPort();
  let threw = false;
  try {
    await capture(db, port, drafter, { text: "   ", scope: "trivial" });
  } catch {
    threw = true;
  }
  assert(threw);
  assertEquals(port.creates().length, 0);
  db.close();
});
