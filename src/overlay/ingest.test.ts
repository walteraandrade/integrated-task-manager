import { assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "./ingest.ts";
import { countOverlayIssues, listOverlayIssues } from "./store.ts";

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

Deno.test("ingest is idempotent: running twice does not duplicate overlay rows", async () => {
  const db = setup();
  const port = createFixtureLinearPort();

  const first = await runIngest(db, port);
  const countAfterFirst = countOverlayIssues(db);

  const second = await runIngest(db, port);
  const countAfterSecond = countOverlayIssues(db);

  assertEquals(countAfterFirst, first.fetched);
  assertEquals(countAfterSecond, countAfterFirst);
  assertEquals(second.ingested, 0);
  assertEquals(second.updated, second.fetched);
  db.close();
});

Deno.test("ingest tolerates an issue without a Sentry link", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());

  const issues = listOverlayIssues(db);
  const withoutLink = issues.filter((i) => i.sentryLink === null);
  assertEquals(withoutLink.length >= 1, true);
  db.close();
});

Deno.test("ingest stores sentry_issue_id as the join key", async () => {
  const db = setup();
  await runIngest(db, createFixtureLinearPort());

  const issues = listOverlayIssues(db);
  const shared = issues.filter((i) => i.sentryIssueId === "4509876543");
  assertEquals(shared.length, 2);
  db.close();
});
