import { assert, assertEquals } from "@std/assert";
import { createClaudeLinearPort, mapIngestResult } from "./claude-adapter.ts";

type Call = { prompt: string; allowedTools: readonly string[] };

// A mock runner records every call and returns a canned payload — so the write
// path is verified WITHOUT spawning `claude` and without any live write-back.
const mockRunner = (payload: unknown) => {
  const calls: Call[] = [];
  const run = (prompt: string, options: { allowedTools?: readonly string[] }) => {
    calls.push({ prompt, allowedTools: options.allowedTools ?? [] });
    return Promise.resolve(payload);
  };
  return { run, calls };
};

const WRITE_TOOLS = [
  "mcp__claude_ai_Linear__save_comment",
  "mcp__claude_ai_Linear__save_issue",
  "mcp__claude_ai_Linear__list_teams",
  "mcp__claude_ai_Linear__list_issue_statuses",
  "mcp__claude_ai_Linear__list_users",
  "mcp__claude_ai_Linear__get_user",
];

Deno.test("mapIngestResult: maps a well-formed issue + parses the Sentry link", () => {
  const issues = mapIngestResult([
    {
      id: "lin_1",
      identifier: "ERR-1",
      title: "Boom",
      priority: 2,
      labels: ["source:sentry", { name: "repo:api" }],
      status: "Triage",
      createdAt: "2026-06-20T08:00:00.000Z",
      updatedAt: "2026-06-24T10:00:00.000Z",
      attachments: [{ title: "Sentry", url: "https://smarthow.sentry.io/issues/4509876543/" }],
    },
  ]);
  assertEquals(issues.length, 1);
  const i = issues[0];
  assertEquals(i.id, "lin_1");
  assertEquals(i.identifier, "ERR-1");
  assertEquals(i.priority, 2);
  assertEquals(i.labels, ["source:sentry", "repo:api"]);
  assertEquals(i.status, "Triage");
  assertEquals(i.sentryIssueId, "4509876543");
  assertEquals(i.sentryLink, "https://smarthow.sentry.io/issues/4509876543/");
});

Deno.test("mapIngestResult: reads status from nested state.name", () => {
  const [i] = mapIngestResult([
    { id: "x", identifier: "ERR-2", state: { name: "In Progress" }, attachments: [] },
  ]);
  assertEquals(i.status, "In Progress");
});

Deno.test("mapIngestResult: drops issues missing id/identifier", () => {
  assertEquals(mapIngestResult([{ title: "no id" }, { id: "y" }]).length, 0);
});

Deno.test("mapIngestResult: non-array -> empty (safe fallback)", () => {
  assertEquals(mapIngestResult(null), []);
  assertEquals(mapIngestResult({ issues: [] }), []);
  assertEquals(mapIngestResult("oops"), []);
});

Deno.test("mapIngestResult: tolerates missing optional fields", () => {
  const [i] = mapIngestResult([{ id: "a", identifier: "ERR-3" }]);
  assertEquals(i.title, "");
  assertEquals(i.priority, null);
  assertEquals(i.labels, []);
  assertEquals(i.attachments, []);
  assertEquals(i.sentryIssueId, undefined);
});

Deno.test("mapIngestResult: recovers identifier-shaped id by swapping in the UUID", () => {
  const [i] = mapIngestResult([
    {
      id: "ENG-198",
      identifier: "a1b2c3d4-1111-2222-3333-444455556666",
      title: "Swapped fields",
      attachments: [{ title: "Sentry", url: "https://smarthow.sentry.io/issues/12345/" }],
    },
  ]);
  assertEquals(i.id, "a1b2c3d4-1111-2222-3333-444455556666");
  assertEquals(i.identifier, "ENG-198");
  assertEquals(i.sentryIssueId, "12345");
});

Deno.test("mapIngestResult: identifier-shaped id with no UUID is kept (not mis-keyed away)", () => {
  const issues = mapIngestResult([
    { id: "ENG-200", identifier: "ENG-200", title: "Both identifier-shaped" },
  ]);
  assertEquals(issues.length, 1);
  assertEquals(issues[0].id, "ENG-200");
  assertEquals(issues[0].identifier, "ENG-200");
});

Deno.test("mapIngestResult: keeps an issue whose attachment is missing its url", () => {
  const issues = mapIngestResult([
    {
      id: "lin_9",
      identifier: "ERR-9",
      title: "No-url attachment",
      attachments: [{ title: "Sentry" }, { url: "https://smarthow.sentry.io/issues/777/" }],
    },
  ]);
  assertEquals(issues.length, 1);
  assertEquals(issues[0].attachments.length, 1);
  assertEquals(issues[0].sentryIssueId, "777");
});

Deno.test("addComment: carries exact id + body, write-only tools, parses commentId", async () => {
  const { run, calls } = mockRunner({ commentId: "cmt_99" });
  const receipt = await createClaudeLinearPort(run).addComment("issue_42", "the body here");
  assertEquals(receipt, { commentId: "cmt_99" });
  assertEquals(calls.length, 1);
  assert(calls[0].prompt.includes("issue_42"), "prompt carries the exact issue id");
  assert(calls[0].prompt.includes("the body here"), "prompt carries the comment body verbatim");
  assertEquals([...calls[0].allowedTools], WRITE_TOOLS);
});

Deno.test("addComment: tolerates a malformed receipt (empty commentId)", async () => {
  const { run } = mockRunner({ nope: true });
  assertEquals(await createClaudeLinearPort(run).addComment("i", "b"), { commentId: "" });
});

Deno.test("setStatus: carries id + target status, write-only tools", async () => {
  const { run, calls } = mockRunner({ ok: true });
  await createClaudeLinearPort(run).setStatus("issue_7", "In Progress");
  assert(calls[0].prompt.includes("issue_7"));
  assert(calls[0].prompt.includes("In Progress"));
  assertEquals([...calls[0].allowedTools], WRITE_TOOLS);
});

Deno.test("setAssignee: null clears, write-only tools", async () => {
  const { run, calls } = mockRunner({ ok: true });
  const port = createClaudeLinearPort(run);
  await port.setAssignee("i1", "alice");
  await port.setAssignee("i2", null);
  assert(calls[0].prompt.includes("alice"));
  assert(/clear/i.test(calls[1].prompt), "null assignee asks to clear");
  assertEquals([...calls[1].allowedTools], WRITE_TOOLS);
});

Deno.test("createIssue: parses {issueId,identifier}; falls back identifier->issueId", async () => {
  const a = mockRunner({ issueId: "lin_x", identifier: "ENG-9" });
  assertEquals(await createClaudeLinearPort(a.run).createIssue({ title: "T", body: "B" }), {
    issueId: "lin_x",
    identifier: "ENG-9",
  });
  assert(a.calls[0].prompt.includes("T") && a.calls[0].prompt.includes("B"));
  const b = mockRunner({ id: "lin_y" });
  assertEquals(await createClaudeLinearPort(b.run).createIssue({ title: "T", body: "B" }), {
    issueId: "lin_y",
    identifier: "lin_y",
  });
});

Deno.test("closeIssue: targets the exact id with the closed status", async () => {
  const { run, calls } = mockRunner({ ok: true });
  await createClaudeLinearPort(run).closeIssue("issue_z");
  assert(calls[0].prompt.includes("issue_z"));
  assert(calls[0].prompt.includes("Done"));
  assertEquals([...calls[0].allowedTools], WRITE_TOOLS);
});

Deno.test("ingest: uses read-only tools (never the write tools)", async () => {
  const { run, calls } = mockRunner([]);
  await createClaudeLinearPort(run).ingest();
  for (const tool of calls[0].allowedTools) {
    assert(!tool.includes("save_"), `read path must not allow write tool ${tool}`);
  }
});

Deno.test("ingest: prompt demands UUID id (not identifier) and the Sentry url verbatim", async () => {
  const { run, calls } = mockRunner([]);
  await createClaudeLinearPort(run).ingest();
  const p = calls[0].prompt;
  assert(/UUID/i.test(p), "prompt must demand the UUID id");
  assert(/identifier/i.test(p), "prompt must distinguish the identifier");
  assert(/verbatim/i.test(p) && /sentry/i.test(p), "prompt must require the Sentry url verbatim");
});
