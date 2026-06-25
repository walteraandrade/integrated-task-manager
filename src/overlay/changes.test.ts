import { assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { diffSince } from "./changes.ts";

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

const seedSignal = (db: ReturnType<typeof openDb>, key: string, createdAt: string): void => {
  db.prepare(
    "INSERT INTO signal (strong_key, is_triage_debt, created_at, updated_at) VALUES (?, 0, ?, ?)",
  ).run(key, createdAt, createdAt);
};

const seedHistory = (
  db: ReturnType<typeof openDb>,
  key: string,
  events: number,
  at: string,
): void => {
  db.prepare(
    `INSERT INTO verdict_history (signal_id, verdict, status, rationale, events_at, last_seen_at, fingerprint_at, at)
     VALUES (?, 'monitor', 'proposed', NULL, ?, NULL, NULL, ?)`,
  ).run(key, events, at);
};

Deno.test("diffSince reports a Signal first seen after the given point as new", () => {
  const db = setup();
  const since = "2026-01-01T00:00:00.000Z";
  seedSignal(db, "sentry:OLD", "2025-12-01T00:00:00.000Z");
  seedSignal(db, "sentry:NEW", "2026-02-01T00:00:00.000Z");

  const changes = diffSince(db, since);
  const news = changes.filter((c) => c.kind === "new").map((c) => c.signalId);
  assertEquals(news, ["sentry:NEW"]);
  db.close();
});

Deno.test("diffSince reports a Signal whose impact grew as escalated", () => {
  const db = setup();
  const since = "2026-01-10T00:00:00.000Z";
  seedSignal(db, "sentry:GROW", "2025-12-01T00:00:00.000Z");
  // Baseline snapshot at/before `since`, then a larger one after it.
  seedHistory(db, "sentry:GROW", 100, "2026-01-05T00:00:00.000Z");
  seedHistory(db, "sentry:GROW", 450, "2026-01-12T00:00:00.000Z");

  const changes = diffSince(db, since);
  const escalated = changes.filter((c) => c.kind === "escalated");
  assertEquals(escalated.length, 1);
  assertEquals(escalated[0].signalId, "sentry:GROW");
  assertEquals(escalated[0].detail, "events 100 → 450");
  db.close();
});

Deno.test("diffSince does not escalate a flat or shrinking impact", () => {
  const db = setup();
  const since = "2026-01-10T00:00:00.000Z";
  seedSignal(db, "sentry:FLAT", "2025-12-01T00:00:00.000Z");
  seedHistory(db, "sentry:FLAT", 200, "2026-01-05T00:00:00.000Z");
  seedHistory(db, "sentry:FLAT", 200, "2026-01-12T00:00:00.000Z");

  const escalated = diffSince(db, since).filter((c) => c.kind === "escalated");
  assertEquals(escalated.length, 0);
  db.close();
});
