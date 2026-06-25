import { assertEquals } from "@std/assert";
import { mapIssueData, mapResource } from "./claude-adapter.ts";

Deno.test("mapIssueData: maps a well-formed payload", () => {
  const data = mapIssueData("4509876543", {
    title: "PrismaClientKnownRequestError",
    status: "unresolved",
    category: "error",
    userCount: 312,
    events: 1487,
    firstSeen: "2026-06-20T08:11:42.000Z",
    lastSeen: "2026-06-24T15:43:10.000Z",
    culprit: "POST /api/checkout",
  });
  assertEquals(data.sentryIssueId, "4509876543");
  assertEquals(data.userCount, 312);
  assertEquals(data.events, 1487);
  assertEquals(data.culprit, "POST /api/checkout");
});

Deno.test("mapIssueData: events falls back to count", () => {
  assertEquals(mapIssueData("1", { count: 50 }).events, 50);
});

Deno.test("mapIssueData: empty/malformed -> safe nulls", () => {
  const data = mapIssueData("1", null);
  assertEquals(data.title, "");
  assertEquals(data.userCount, null);
  assertEquals(data.events, null);
  assertEquals(data.status, null);
});

Deno.test("mapResource: joins array fingerprint, keeps stacktrace", () => {
  assertEquals(mapResource({ fingerprint: ["a", "b"], stacktrace: "at x" }), {
    fingerprint: "a:b",
    stacktrace: "at x",
  });
});

Deno.test("mapResource: empty -> nulls", () => {
  assertEquals(mapResource(undefined), { fingerprint: null, stacktrace: null });
});
