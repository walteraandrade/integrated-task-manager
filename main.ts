import { loadConfig } from "./src/config.ts";
import { openDb } from "./src/db/index.ts";
import { migrate } from "./src/db/migrate.ts";
import { catchUpOnLaunch } from "./src/pass/scheduler.ts";
import { startServer } from "./src/server/server.ts";

const main = (): void => {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  const applied = migrate(db);
  if (applied.length > 0) {
    console.info(`migrations applied: ${applied.join(", ")}`);
  }
  // Catch-up runs without blocking server startup — /health stays up even if the
  // Pass is slow or fails (watermark stays stale → retried next launch).
  catchUpOnLaunch(db, config);
  startServer(config, db);
  console.info(`listening on http://${config.hostname}:${config.port}`);
};

if (import.meta.main) {
  main();
}
