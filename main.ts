import { loadConfig } from "./src/config.ts";
import { openDb } from "./src/db/index.ts";
import { migrate } from "./src/db/migrate.ts";
import { startServer } from "./src/server/server.ts";

const main = (): void => {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  const applied = migrate(db);
  if (applied.length > 0) {
    console.info(`migrations applied: ${applied.join(", ")}`);
  }
  startServer(config, db);
  console.info(`listening on http://${config.hostname}:${config.port}`);
};

if (import.meta.main) {
  main();
}
