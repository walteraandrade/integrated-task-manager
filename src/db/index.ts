import { DatabaseSync } from "node:sqlite";
import { dirname } from "@std/path";

export type Db = DatabaseSync;

export const openDb = (path: string): Db => {
  if (path !== ":memory:") {
    Deno.mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  return db;
};
