import type { Config } from "../config.ts";
import type { Db } from "../db/index.ts";
import { runPass } from "./orchestrator.ts";
import { readLastPass, shouldRunCatchUp } from "./watermark.ts";

// Catch-up-on-launch (ADR 0006): no Deno.cron. On boot, run a Pass iff the
// watermark is stale. Non-fatal — a failing Pass is logged and swallowed so the
// server still comes up; the watermark stays stale and is retried next launch.
export const catchUpOnLaunch = async (db: Db, config: Config): Promise<void> => {
  const lastPass = readLastPass(db);
  if (!shouldRunCatchUp(lastPass, config.passStaleHours)) {
    console.info(`catch-up skipped: last pass ${lastPass} within ${config.passStaleHours}h`);
    return;
  }
  console.info(
    `catch-up pass starting: last pass ${lastPass ?? "never"} (stale > ${config.passStaleHours}h)`,
  );
  try {
    const { pass, changes } = await runPass(db, config);
    if (pass.status === "success") {
      console.info(
        `catch-up pass ${pass.id} ok: ${pass.counts.signals} signals, ${changes.length} changes`,
      );
    } else {
      console.error(`catch-up pass ${pass.id} failed: ${pass.error} — watermark left stale`);
    }
  } catch (err) {
    console.error(`catch-up pass crashed: ${err} — watermark left stale`);
  }
};
