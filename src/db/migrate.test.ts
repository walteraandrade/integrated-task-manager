import { assertEquals } from "@std/assert";
import { openDb } from "./index.ts";
import { migrate } from "./migrate.ts";

Deno.test("migrate creates meta with nullable last_pass watermark", () => {
  const db = openDb(":memory:");
  migrate(db);

  const cols = db.prepare("PRAGMA table_info(meta)").all() as Array<
    { name: string; notnull: number }
  >;
  const lastPass = cols.find((c) => c.name === "value");
  assertEquals(lastPass?.notnull, 0);

  const row = db.prepare("SELECT value FROM meta WHERE key = 'last_pass'").get() as
    | { value: string | null }
    | undefined;
  assertEquals(row?.value, null);
  db.close();
});

Deno.test("migrate is idempotent", () => {
  const db = openDb(":memory:");
  const first = migrate(db);
  const second = migrate(db);
  assertEquals(first, [
    "0001_baseline_overlay",
    "0002_overlay_ingest_fields",
    "0003_signal_grouping",
    "0004_enrichment",
    "0005_verdict",
    "0006_writeback",
    "0007_pass",
    "0008_regression",
    "0009_merge_suggestion",
    "0010_signal_alias",
    "0011_owner",
    "0012_captured_task",
  ]);
  assertEquals(second, []);
  db.close();
});

Deno.test("baseline creates overlay_issue table", () => {
  const db = openDb(":memory:");
  migrate(db);
  const t = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='overlay_issue'",
  ).get();
  assertEquals((t as { name: string }).name, "overlay_issue");
  db.close();
});
