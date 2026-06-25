import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  buildJsonArgs,
  buildStreamArgs,
  createLineEventReader,
  eventToChatEvents,
  extractResultJson,
} from "./claude-cli.ts";

Deno.test("buildJsonArgs: sets print, json output, permission-mode default", () => {
  const args = buildJsonArgs("hi");
  assertEquals(args[0], "-p");
  assertEquals(args[1], "hi");
  assert(args.includes("--output-format"));
  assertEquals(args[args.indexOf("--output-format") + 1], "json");
  assertEquals(args[args.indexOf("--permission-mode") + 1], "default");
});

Deno.test("buildJsonArgs: allowedTools joined and passed through", () => {
  const args = buildJsonArgs("hi", { allowedTools: ["mcp__a__x", "mcp__b"] });
  assertEquals(args[args.indexOf("--allowedTools") + 1], "mcp__a__x,mcp__b");
});

Deno.test("buildJsonArgs: omits allowedTools when empty", () => {
  assert(!buildJsonArgs("hi", { allowedTools: [] }).includes("--allowedTools"));
  assert(!buildJsonArgs("hi").includes("--allowedTools"));
});

Deno.test("buildJsonArgs: appends system prompt and model when given", () => {
  const args = buildJsonArgs("hi", { systemPrompt: "be terse", model: "claude-opus-4-8" });
  assertEquals(args[args.indexOf("--append-system-prompt") + 1], "be terse");
  assertEquals(args[args.indexOf("--model") + 1], "claude-opus-4-8");
});

Deno.test("buildStreamArgs: stream-json + verbose", () => {
  const args = buildStreamArgs("hi", { allowedTools: ["mcp__sentry"] });
  assertEquals(args[args.indexOf("--output-format") + 1], "stream-json");
  assert(args.includes("--verbose"));
  assertEquals(args[args.indexOf("--allowedTools") + 1], "mcp__sentry");
});

Deno.test("extractResultJson: parses the .result string as JSON", () => {
  const env = { is_error: false, result: '[{"id":"1"}]' };
  assertEquals(extractResultJson(env), [{ id: "1" }]);
});

Deno.test("extractResultJson: strips ```json code fences", () => {
  const env = { is_error: false, result: '```json\n{"a":1}\n```' };
  assertEquals(extractResultJson(env), { a: 1 });
});

Deno.test("extractResultJson: strips bare ``` fences", () => {
  const env = { is_error: false, result: '```\n{"a":2}\n```' };
  assertEquals(extractResultJson(env), { a: 2 });
});

Deno.test("extractResultJson: recovers JSON after a prose preamble (S15)", () => {
  const env = {
    is_error: false,
    result: 'Assignee de ENG-216 definido como Walter.\n\n```json\n{"ok":true}\n```',
  };
  assertEquals(extractResultJson(env), { ok: true });
});

Deno.test("extractResultJson: recovers bare JSON object after prose, no fence", () => {
  const env = { is_error: false, result: 'Done. {"commentId":"c1"}' };
  assertEquals(extractResultJson(env), { commentId: "c1" });
});

Deno.test("extractResultJson: is_error throws", () => {
  assertThrows(() => extractResultJson({ is_error: true, subtype: "error_max_turns" }));
});

Deno.test("extractResultJson: non-JSON result throws", () => {
  assertThrows(() => extractResultJson({ is_error: false, result: "not json" }));
});

Deno.test("eventToChatEvents: assistant text block -> text event", () => {
  const events = eventToChatEvents({
    type: "assistant",
    message: { content: [{ type: "text", text: "hello world" }] },
  });
  assertEquals(events, [{ type: "text", delta: "hello world" }]);
});

Deno.test("eventToChatEvents: assistant tool_use block -> tool_call event", () => {
  const events = eventToChatEvents({
    type: "assistant",
    message: {
      content: [{ type: "tool_use", name: "mcp__sentry__search_issues", input: { q: "x" } }],
    },
  });
  assertEquals(events, [
    { type: "tool_call", name: "mcp__sentry__search_issues", input: { q: "x" } },
  ]);
});

Deno.test("eventToChatEvents: result event -> done", () => {
  assertEquals(eventToChatEvents({ type: "result", subtype: "success", is_error: false }), [
    { type: "done", answeredBy: "claude" },
  ]);
});

Deno.test("eventToChatEvents: system/rate_limit events are ignored", () => {
  assertEquals(eventToChatEvents({ type: "system", subtype: "init" }), []);
  assertEquals(eventToChatEvents({ type: "rate_limit_event" }), []);
});

Deno.test("createLineEventReader: tolerates a JSON event split across chunks", () => {
  const reader = createLineEventReader();
  const line = JSON.stringify({
    type: "assistant",
    message: { content: [{ type: "text", text: "split" }] },
  });
  const mid = Math.floor(line.length / 2);
  assertEquals(reader.push(line.slice(0, mid)), []); // partial -> nothing yet
  assertEquals(reader.push(line.slice(mid) + "\n"), [{ type: "text", delta: "split" }]);
});

Deno.test("createLineEventReader: emits multiple complete lines in one chunk", () => {
  const reader = createLineEventReader();
  const a = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "a" }] } });
  const b = JSON.stringify({ type: "result", subtype: "success" });
  const events = reader.push(`${a}\n${b}\n`);
  assertEquals(events, [
    { type: "text", delta: "a" },
    { type: "done", answeredBy: "claude" },
  ]);
});

Deno.test("createLineEventReader: flush drains a final unterminated line", () => {
  const reader = createLineEventReader();
  reader.push('{"type":"result","subtype":"success"}'); // no trailing newline
  assertEquals(reader.flush(), [{ type: "done", answeredBy: "claude" }]);
});

Deno.test("createLineEventReader: garbage lines are skipped", () => {
  const reader = createLineEventReader();
  assertEquals(reader.push("not json\n\n"), []);
});

Deno.test("eventToChatEvents: empty text block is skipped", () => {
  assertEquals(
    eventToChatEvents({ type: "assistant", message: { content: [{ type: "text", text: "" }] } }),
    [],
  );
});
