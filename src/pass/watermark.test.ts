import { assertEquals } from "@std/assert";
import { shouldRunCatchUp } from "./watermark.ts";

const now = new Date("2026-06-25T12:00:00.000Z");

Deno.test("shouldRunCatchUp: null watermark always runs", () => {
  assertEquals(shouldRunCatchUp(null, 12, now), true);
});

Deno.test("shouldRunCatchUp: stale watermark runs", () => {
  const stale = "2026-06-24T12:00:00.000Z"; // 24h old
  assertEquals(shouldRunCatchUp(stale, 12, now), true);
});

Deno.test("shouldRunCatchUp: fresh watermark skips", () => {
  const fresh = "2026-06-25T08:00:00.000Z"; // 4h old
  assertEquals(shouldRunCatchUp(fresh, 12, now), false);
});

Deno.test("shouldRunCatchUp: unparseable watermark runs (treated as never)", () => {
  assertEquals(shouldRunCatchUp("not-a-date", 12, now), true);
});
