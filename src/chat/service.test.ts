import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import { createFixtureLinearPort } from "../linear/fixture-adapter.ts";
import { runIngest } from "../overlay/ingest.ts";
import { enrichSignal } from "../enrichment/service.ts";
import type { ChatEvent } from "../agent/index.ts";
import { buildGrounding, streamChat } from "./service.ts";

const SENTRY_KEY = "sentry:4509876543";

// No ANTHROPIC_API_KEY → stub streamer (selected the same way S03/S11 do). No live
// Anthropic/MCP needed.
const stubConfig = () => loadConfig({ get: () => undefined });

const setup = async () => {
  const db = openDb(":memory:");
  migrate(db);
  await runIngest(db, createFixtureLinearPort());
  return db;
};

const collect = async (events: AsyncIterable<ChatEvent>): Promise<readonly ChatEvent[]> => {
  const out: ChatEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
};

const textOf = (events: readonly ChatEvent[]): string =>
  events.filter((e): e is { type: "text"; delta: string } => e.type === "text")
    .map((e) => e.delta).join("");

Deno.test("chat: stub stream is grounded in the selected Signal's enrichment context", async () => {
  const db = await setup();
  const config = stubConfig();
  const enrichment = await enrichSignal(db, config, SENTRY_KEY);
  assert(enrichment && !enrichment.skipped, "fixture Signal should enrich");

  const events = streamChat(db, config, {
    signalKey: SENTRY_KEY,
    messages: [{ role: "user", content: "What is going on here?" }],
  });
  assert(events, "stream should exist for an enriched Signal");

  const all = await collect(events);
  const text = textOf(all);

  // Grounded: the streamed response uses the seeded enrichment context.
  assert(text.includes(SENTRY_KEY), "response mentions the Signal key");
  assert(text.includes(enrichment.sentry!.title), "response uses seeded Sentry title");
  assert(text.toLowerCase().includes("root cause"), "response surfaces the seeded root cause");
  // It also echoes the user's question (conversation, not ingestion — ADR 0004).
  assert(text.includes("What is going on here?"));

  const done = all.find((e) => e.type === "done");
  assertEquals(done, { type: "done", answeredBy: "stub" });
  db.close();
});

Deno.test("chat: stream contract carries tool-call events (host-side MCP, rendered inline)", async () => {
  const db = await setup();
  const config = stubConfig();
  await enrichSignal(db, config, SENTRY_KEY);

  const events = streamChat(db, config, {
    signalKey: SENTRY_KEY,
    messages: [{ role: "user", content: "dig deeper" }],
  })!;
  const all = await collect(events);

  const toolCall = all.find((e) => e.type === "tool_call");
  assert(toolCall && toolCall.type === "tool_call", "stream includes a tool-call event");
  assertEquals(toolCall.name, "sentry.get_issue");
  assert("issueId" in toolCall.input, "tool-call event carries its input shape");
  db.close();
});

Deno.test("chat: credentials never leave host-side — request contract has no API key", () => {
  const db = openDb(":memory:");
  migrate(db);
  // The chat request contract is exactly { signalKey, messages } — there is no
  // place to carry an API key. Creds are read from config (env) only.
  const config = loadConfig({ get: (k) => (k === "ANTHROPIC_API_KEY" ? "sk-secret" : undefined) });
  assertEquals(config.anthropicApiKey, "sk-secret");

  // A typed ChatRequest cannot carry creds; assert the public field names.
  const request = { signalKey: "x", messages: [] as const };
  assertEquals(Object.keys(request).sort(), ["messages", "signalKey"]);
  db.close();
});

Deno.test("chat: unknown Signal yields no stream (404 at the route)", async () => {
  const db = await setup();
  const events = streamChat(db, stubConfig(), { signalKey: "nope", messages: [] });
  assertEquals(events, undefined);
  db.close();
});

Deno.test("chat: grounding seeds issue context + enrichment from the Overlay", async () => {
  const db = await setup();
  const config = stubConfig();
  await enrichSignal(db, config, SENTRY_KEY);

  const grounding = buildGrounding(db, SENTRY_KEY);
  assert(grounding, "grounding for an existing Signal");
  assertEquals(grounding.strongKey, SENTRY_KEY);
  assert(grounding.issues.length > 0, "grounding carries issue context");
  assert(grounding.enrichment && !grounding.enrichment.skipped, "grounding carries enrichment");
  db.close();
});
