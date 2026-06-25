import type { Db } from "../index.ts";
import * as m0001 from "./0001_baseline_overlay.ts";
import * as m0002 from "./0002_overlay_ingest_fields.ts";

export type Migration = {
  readonly id: string;
  readonly up: (db: Db) => void;
};

export const migrations: readonly Migration[] = [m0001, m0002];
