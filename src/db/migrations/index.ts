import type { Db } from "../index.ts";
import * as m0001 from "./0001_baseline_overlay.ts";
import * as m0002 from "./0002_overlay_ingest_fields.ts";
import * as m0003 from "./0003_signal_grouping.ts";
import * as m0004 from "./0004_enrichment.ts";
import * as m0005 from "./0005_verdict.ts";
import * as m0006 from "./0006_writeback.ts";
import * as m0007 from "./0007_pass.ts";
import * as m0008 from "./0008_regression.ts";
import * as m0009 from "./0009_merge_suggestion.ts";
import * as m0010 from "./0010_signal_alias.ts";
import * as m0011 from "./0011_owner.ts";
import * as m0012 from "./0012_captured_task.ts";

export type Migration = {
  readonly id: string;
  readonly up: (db: Db) => void;
};

export const migrations: readonly Migration[] = [
  m0001,
  m0002,
  m0003,
  m0004,
  m0005,
  m0006,
  m0007,
  m0008,
  m0009,
  m0010,
  m0011,
  m0012,
];
