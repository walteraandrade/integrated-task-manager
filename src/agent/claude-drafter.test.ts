import { assertEquals } from "@std/assert";
import { parseDrafts } from "./claude-drafter.ts";

Deno.test("parseDrafts: maps an array of {title,body}", () => {
  assertEquals(parseDrafts([{ title: "A", body: "do a" }, { title: "B", body: "do b" }]), [
    { title: "A", body: "do a" },
    { title: "B", body: "do b" },
  ]);
});

Deno.test("parseDrafts: defaults missing body to empty string", () => {
  assertEquals(parseDrafts([{ title: "A" }]), [{ title: "A", body: "" }]);
});

Deno.test("parseDrafts: drops entries without a string title", () => {
  assertEquals(parseDrafts([{ body: "x" }, { title: 3 }, { title: "ok" }]), [
    { title: "ok", body: "" },
  ]);
});

Deno.test("parseDrafts: non-array -> empty (drives stub fallback)", () => {
  assertEquals(parseDrafts(null), []);
  assertEquals(parseDrafts({ drafts: [] }), []);
});
