import type { Db } from "../index.ts";
import * as m0001 from "./0001_baseline_overlay.ts";

export type Migration = {
  readonly id: string;
  readonly up: (db: Db) => void;
};

export const migrations: readonly Migration[] = [m0001];
