import type { Db } from "../db/index.ts";

// The stale watermark: meta.last_pass holds the finish time of the most recent
// SUCCESSFUL Pass (ADR 0006). It is the only durable trigger state — boot reads
// it, a successful Pass advances it, a failed Pass leaves it untouched.
export const readLastPass = (db: Db): string | null => {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'last_pass'").get() as
    | { value: string | null }
    | undefined;
  return row?.value ?? null;
};

export const advanceLastPass = (db: Db, at: string): void => {
  db.prepare("UPDATE meta SET value = ? WHERE key = 'last_pass'").run(at);
};

// Pure catch-up decision (ADR 0006): NOT a wall-clock cron — runs at launch when
// the watermark is null (never run) or older than the stale window. A fresh
// watermark skips. Extracted so the run/skip logic is unit-tested without a DB.
export const shouldRunCatchUp = (
  lastPass: string | null,
  staleHours: number,
  now: Date = new Date(),
): boolean => {
  if (lastPass === null) return true;
  const last = Date.parse(lastPass);
  if (Number.isNaN(last)) return true;
  const ageHours = (now.getTime() - last) / 3_600_000;
  return ageHours >= staleHours;
};
