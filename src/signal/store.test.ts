import { assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { listTriageItems, resolveAndPersist, setSignalState } from "./store.ts";

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

Deno.test("persistence: strong-matched issues land in one Triage Item, no-match becomes triage debt", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());

  const items = listTriageItems(db);
  const shared = items.find((i) => i.strongKey === "sentry:4509876543");
  assertEquals(shared?.issues.map((i) => i.linearIssueId).sort(), ["lin_001", "lin_002"]);

  const debt = items.filter((i) => i.isTriageDebt);
  assertEquals(debt.some((i) => i.issues.some((x) => x.linearIssueId === "lin_004")), true);
  db.close();
});

Deno.test("persistence is idempotent: re-resolving does not duplicate Signals", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());
  const first = listTriageItems(db).map((i) => i.signalId).sort();

  resolveAndPersist(db);
  resolveAndPersist(db);
  const second = listTriageItems(db).map((i) => i.signalId).sort();

  assertEquals(second, first);
  db.close();
});

Deno.test("state preservation: re-resolution leaves an existing non-null Signal state untouched", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());

  setSignalState(db, "sentry:4509876543", "actionable");
  resolveAndPersist(db);
  resolveAndPersist(db);

  const signal = listTriageItems(db).find((i) => i.signalId === "sentry:4509876543");
  assertEquals(signal?.state, "actionable");
  db.close();
});

Deno.test("identity integrity: after an ON CONFLICT re-run every overlay_issue.signal_id points to a surviving Signal", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());
  resolveAndPersist(db);

  const orphans = db.prepare(
    `SELECT COUNT(*) AS n FROM overlay_issue oi
     WHERE oi.signal_id IS NOT NULL
       AND oi.signal_id NOT IN (SELECT strong_key FROM signal)`,
  ).get() as { n: number };
  assertEquals(orphans.n, 0);
  db.close();
});

Deno.test("err toward not-merging through persistence: two different null-id issues stay separate", () => {
  const db = setup();
  const insert = db.prepare(
    `INSERT INTO overlay_issue (id, linear_issue_id, sentry_issue_id) VALUES (@id, @lid, NULL)`,
  );
  insert.run({ id: "lin_x", lid: "lin_x" });
  insert.run({ id: "lin_y", lid: "lin_y" });

  resolveAndPersist(db);

  const items = listTriageItems(db);
  const x = items.find((i) => i.signalId === "linear:lin_x");
  const y = items.find((i) => i.signalId === "linear:lin_y");
  assertEquals(x?.issues.map((i) => i.linearIssueId), ["lin_x"]);
  assertEquals(y?.issues.map((i) => i.linearIssueId), ["lin_y"]);
  assertEquals(x?.isTriageDebt, true);
  assertEquals(y?.isTriageDebt, true);
  db.close();
});
