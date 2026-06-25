import type { Db } from "./index.ts";
import { type Migration, migrations as defaultMigrations } from "./migrations/index.ts";

const ensureRegistry = (db: Db): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
};

const isApplied = (db: Db, id: string): boolean =>
  db.prepare("SELECT 1 FROM schema_migrations WHERE id = ?").get(id) !== undefined;

const applyOne = (db: Db, migration: Migration): void => {
  db.exec("BEGIN");
  try {
    migration.up(db);
    db.prepare("INSERT INTO schema_migrations (id) VALUES (?)").run(migration.id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
};

export const migrate = (
  db: Db,
  migrations: readonly Migration[] = defaultMigrations,
): readonly string[] => {
  ensureRegistry(db);
  const ordered = [...migrations].sort((a, b) => a.id.localeCompare(b.id));
  const applied: string[] = [];
  for (const migration of ordered) {
    if (isApplied(db, migration.id)) continue;
    applyOne(db, migration);
    applied.push(migration.id);
  }
  return applied;
};
