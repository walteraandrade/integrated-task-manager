import type { ChatEvent } from "./chat.ts";
import type { Config } from "../config.ts";

// THE single place that knows the `claude -p` (Claude Code CLI) wire shape (ADR 0007).
// Every claude-cli adapter goes through here; nothing else spawns the binary or
// parses its output. The CLI runs on the user's Claude subscription and inherits
// the already-connected MCP servers (Linear/Sentry/PostHog) — no API key, no OAuth.

export type ClaudeJsonOptions = {
  readonly allowedTools?: readonly string[];
  readonly systemPrompt?: string;
  readonly timeoutMs?: number;
  readonly model?: string;
  // S16: cancel an in-flight `claude -p` (SIGTERM the subprocess) when the Pass
  // is cancelled. Distinct from a timeout breach — an abort throws "cancelled".
  readonly signal?: AbortSignal;
};

export type ClaudeStreamOptions = {
  readonly allowedTools?: readonly string[];
  readonly systemPrompt?: string;
};

// The `claude -p` wall-clock budget (S13). The live ingest/Pass path does a
// per-issue MCP loop that exceeds 120s and gets SIGTERMed; the default is raised
// to 600s and ITM_CLAUDE_TIMEOUT_MS overrides. A breach surfaces as a thrown
// error caught by the background job tracker — never an uncaught 500.
const defaultTimeoutMs = (): number => {
  const raw = Deno.env.get("ITM_CLAUDE_TIMEOUT_MS");
  const parsed = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 600_000;
};

// Build the `claude -p` argv for a one-shot structured call. Exposed for unit tests
// so prompt/flag construction is verifiable without spawning anything.
export const buildJsonArgs = (prompt: string, options: ClaudeJsonOptions = {}): string[] => {
  const args = ["-p", prompt, "--output-format", "json", "--permission-mode", "default"];
  if (options.allowedTools && options.allowedTools.length > 0) {
    args.push("--allowedTools", options.allowedTools.join(","));
  }
  if (options.systemPrompt) args.push("--append-system-prompt", options.systemPrompt);
  if (options.model) args.push("--model", options.model);
  return args;
};

// Build the `claude -p` argv for a streaming chat call.
export const buildStreamArgs = (prompt: string, options: ClaudeStreamOptions = {}): string[] => {
  const args = [
    "-p",
    prompt,
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    "default",
  ];
  if (options.allowedTools && options.allowedTools.length > 0) {
    args.push("--allowedTools", options.allowedTools.join(","));
  }
  if (options.systemPrompt) args.push("--append-system-prompt", options.systemPrompt);
  return args;
};

type ResultEnvelope = {
  readonly type?: string;
  readonly is_error?: boolean;
  readonly subtype?: string;
  readonly result?: unknown;
};

// Strip ```json fences the model sometimes wraps strict-JSON answers in, then parse.
// Exposed for unit tests.
export const extractResultJson = (envelope: unknown): unknown => {
  const env = envelope as ResultEnvelope;
  if (env?.is_error) {
    throw new Error(`claude -p reported is_error (subtype=${env.subtype ?? "?"})`);
  }
  const result = env?.result;
  if (typeof result !== "string") {
    throw new Error("claude -p returned no string result to parse");
  }
  const cleaned = extractJsonText(result);
  if (cleaned === undefined) {
    throw new Error(`claude -p result had no JSON: ${result.trim().slice(0, 200)}`);
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`claude -p result was not valid JSON: ${cleaned.slice(0, 200)}`);
  }
};

// Recover the strict-JSON payload from a `claude -p` result string. The model is
// asked for bare JSON but nondeterministically wraps it in a ```json fence and/or
// prefaces it with prose (e.g. "Assignee set.\n\n```json\n{...}```"). Try, in
// order: a fenced block anywhere; the whole trimmed string; the first balanced
// {...} / [...] slice. Exposed for unit tests.
export const extractJsonText = (text: string): string | undefined => {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:[a-zA-Z]*)\n?([\s\S]*?)```/);
  if (fenced) return fenced[1].trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  const objStart = trimmed.indexOf("{");
  const objEnd = trimmed.lastIndexOf("}");
  const arrStart = trimmed.indexOf("[");
  const arrEnd = trimmed.lastIndexOf("]");
  const start = arrStart !== -1 && (objStart === -1 || arrStart < objStart) ? arrStart : objStart;
  const end = start === arrStart ? arrEnd : objEnd;
  if (start !== -1 && end > start) return trimmed.slice(start, end + 1);
  return undefined;
};

// Spawn `claude -p` with --output-format json, parse the envelope, throw on is_error,
// then extract+parse the `.result` string as JSON. The caller validates the shape.
export const claudeJson = async (
  prompt: string,
  options: ClaudeJsonOptions = {},
): Promise<unknown> => {
  if (options.signal?.aborted) throw new Error("cancelled");
  const args = buildJsonArgs(prompt, options);
  const command = new Deno.Command("claude", { args, stdout: "piped", stderr: "piped" });
  const child = command.spawn();
  const timeout = options.timeoutMs ?? defaultTimeoutMs();
  const kill = () => {
    try {
      child.kill("SIGTERM");
    } catch {
      // already exited
    }
  };
  const timer = setTimeout(kill, timeout);
  const onAbort = () => kill();
  options.signal?.addEventListener("abort", onAbort);
  let output: Deno.CommandOutput;
  try {
    output = await child.output();
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
  if (options.signal?.aborted) throw new Error("cancelled");
  const stdout = new TextDecoder().decode(output.stdout);
  if (!output.success && stdout.trim().length === 0) {
    const stderr = new TextDecoder().decode(output.stderr);
    throw new Error(`claude -p exited ${output.code}: ${stderr.slice(0, 300)}`);
  }
  let envelope: unknown;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`claude -p stdout was not JSON: ${stdout.slice(0, 200)}`);
  }
  return extractResultJson(envelope);
};

// Translate ONE parsed stream-json event into zero or more ChatEvents.
// Exposed for unit tests. `assistant` events carry full content blocks (text +
// tool_use); the CLI does not stream token deltas in this format, so each text
// block is emitted as a single `text` event. The `result` event closes the stream.
export const eventToChatEvents = (event: unknown): readonly ChatEvent[] => {
  const e = event as {
    type?: string;
    subtype?: string;
    is_error?: boolean;
    message?: {
      content?: readonly { type?: string; text?: string; name?: string; input?: unknown }[];
    };
  };
  if (e?.type === "assistant" && Array.isArray(e.message?.content)) {
    const out: ChatEvent[] = [];
    for (const block of e.message!.content!) {
      if (block?.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        out.push({ type: "text", delta: block.text });
      } else if (block?.type === "tool_use" && typeof block.name === "string") {
        out.push({
          type: "tool_call",
          name: block.name,
          input: (block.input ?? {}) as Record<string, unknown>,
        });
      }
    }
    return out;
  }
  if (e?.type === "result") {
    return [{ type: "done", answeredBy: "claude" }];
  }
  return [];
};

// Stateful newline-delimited JSON splitter that tolerates partial lines across
// chunk boundaries. `push` returns the ChatEvents from any COMPLETE lines now
// available; `flush` drains a final unterminated line. Exposed for unit tests so
// partial-line tolerance is verifiable without spawning the CLI.
export const createLineEventReader = () => {
  let buffer = "";
  const drain = (line: string): readonly ChatEvent[] => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return [];
    try {
      return eventToChatEvents(JSON.parse(trimmed));
    } catch {
      return [];
    }
  };
  return {
    push: (chunk: string): readonly ChatEvent[] => {
      buffer += chunk;
      const out: ChatEvent[] = [];
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        out.push(...drain(buffer.slice(0, newline)));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
      return out;
    },
    flush: (): readonly ChatEvent[] => {
      const out = drain(buffer);
      buffer = "";
      return out;
    },
  };
};

// Spawn `claude -p` with --output-format stream-json --verbose, read stdout
// line-by-line (tolerating partial lines), and yield mapped ChatEvents.
export const claudeStream = async function* (
  prompt: string,
  options: ClaudeStreamOptions = {},
): AsyncIterable<ChatEvent> {
  const args = buildStreamArgs(prompt, options);
  const command = new Deno.Command("claude", { args, stdout: "piped", stderr: "piped" });
  const child = command.spawn();
  const decoder = new TextDecoder();
  const reader = createLineEventReader();
  let sawDone = false;
  const emit = function* (events: readonly ChatEvent[]) {
    for (const ev of events) {
      if (ev.type === "done") sawDone = true;
      yield ev;
    }
  };
  for await (const chunk of child.stdout) {
    yield* emit(reader.push(decoder.decode(chunk, { stream: true })));
  }
  yield* emit(reader.flush());
  await child.status;
  if (!sawDone) yield { type: "done", answeredBy: "claude" };
};

let availableCache: boolean | undefined;

// Detect the `claude` binary on PATH (cached). Drives adapter selection.
export const claudeAvailable = (): boolean => {
  if (availableCache !== undefined) return availableCache;
  try {
    const output = new Deno.Command("claude", {
      args: ["--version"],
      stdout: "null",
      stderr: "null",
    }).outputSync();
    availableCache = output.success;
  } catch {
    availableCache = false;
  }
  return availableCache;
};

// Test seam: force the cached availability (used by selection unit tests).
export const __setClaudeAvailable = (value: boolean | undefined): void => {
  availableCache = value;
};

// The single adapter-selection rule shared by every port factory (ADR 0007):
// use the claude-cli adapter when mode is "auto" AND the `claude` binary is on
// PATH; otherwise the offline fixture/stub. `ITM_AGENT=stub` forces fixtures/stubs.
export const useClaudeCli = (config: Config): boolean =>
  config.agentMode === "auto" && claudeAvailable();
