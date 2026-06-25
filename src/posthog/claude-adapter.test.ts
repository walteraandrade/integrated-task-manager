import { assertEquals } from "@std/assert";
import { mapImpact } from "./claude-adapter.ts";

Deno.test("mapImpact: maps a confident match", () => {
  assertEquals(
    mapImpact({ occurrences: 10, users: 4, sessions: 7, firstSeen: "a", lastSeen: "b" }),
    { occurrences: 10, users: 4, sessions: 7, firstSeen: "a", lastSeen: "b" },
  );
});

Deno.test("mapImpact: match:false -> undefined", () => {
  assertEquals(mapImpact({ match: false }), undefined);
});

Deno.test("mapImpact: null/empty -> undefined (tolerate absence)", () => {
  assertEquals(mapImpact(null), undefined);
  assertEquals(mapImpact({}), undefined);
});

Deno.test("mapImpact: falls back count->occurrences, userCount->users", () => {
  assertEquals(mapImpact({ count: 3, userCount: 2 })?.occurrences, 3);
  assertEquals(mapImpact({ count: 3, userCount: 2 })?.users, 2);
});
