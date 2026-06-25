# Embedded agent = `claude -p` subprocess on the user's subscription

ADR 0006 specified the embedded agent as the **Anthropic SDK `toolRunner`** with `claude-opus-4-8`, authenticated by an `ANTHROPIC_API_KEY` (per-token API billing), with MCP wired host-side via the SDK. This ADR **supersedes that agent/auth choice** (the rest of ADR 0006 — Deno single process, `node:sqlite`, catch-up scheduler, TanStack SPA, zero `--unstable` — still stands).

**Decision: the embedded agent is a `claude -p` (Claude Code CLI, print mode) subprocess, authenticated by the user's Claude subscription, and MCP is provided by the Claude Code CLI's already-connected servers — not the Anthropic API and not an in-process SDK loop.**

## Why

The user wants to use his **Claude subscription**, not pay per-token via the Anthropic API. Two facts make `claude -p` the right fit:

1. **Subscription auth, no API key.** `claude -p "<task>" --output-format json|stream-json` runs a full agentic loop on the logged-in Claude Code session. No `ANTHROPIC_API_KEY`, no per-token billing — usage counts against the subscription's rate limits.
2. **MCP is already solved.** The user's Claude Code CLI already has **Linear, Sentry, and PostHog `✔ Connected`** (OAuth done). A headless `claude -p` spawned from the app **inherits** those user-scope MCP servers — verified: `claude -p "list Linear teams, return JSON" --allowedTools mcp__claude_ai_Linear__list_teams --output-format json` returned the real `ENG`/`WOR` teams with no extra auth. So the "MCP host-side" requirement (ADR 0005) is satisfied with **zero new OAuth and zero credential handling by the app**.

This collapses the two hardest live-wiring problems (LLM auth + MCP auth) into one already-authenticated tool.

## How

- **Shared wrapper** (`src/agent/claude-cli.ts`): spawns `claude -p`. Two modes:
  - one-shot `--output-format json` → returns the `result` string; for structured ops the prompt demands **strict JSON**, which the app validates (and retries/falls back on malformed output).
  - chat `--output-format stream-json` → parsed into the existing `ChatEvent` stream (`text` / `tool_call` / `done`), so the chat UI's inline tool-call rendering works unchanged.
  - Tool scope per call via `--allowedTools` (e.g. `mcp__claude_ai_Linear__list_issues`, or the coarse `mcp__sentry` to allow a whole server). Read-only calls allow only read tools; write-back allows only `mcp__claude_ai_Linear__save_comment`/`save_issue`.
- **Adapter selection**: each boundary port (Linear ingest/write-back, Sentry, PostHog) and the agent ports (RootCauseAnalyzer, IssueDrafter, ChatStreamer) gain a **claude-cli adapter**, selected by default when the `claude` binary is on `PATH`. The **fixture/stub** adapters remain the fallback (offline / CI / tests) so the app still boots and the whole unit suite runs with no subscription and no live calls.
- **Determinism & safety kept app-side**: structured I/O is validated against the expected shape before use. **Write-back idempotency stays in the app** — the `writeback` markers table decides whether to invoke `claude -p` at all, so the proposed→confirmed gate and no-double-post guarantees are unchanged; `claude -p` is only the transport for the actual Linear write.

## Consequences / trade-offs

- **No `ANTHROPIC_API_KEY`** in config; instead the app detects/uses the `claude` CLI. `--allow-run` (for the `claude` subprocess) is now a required Deno permission. Document the `claude` dependency.
- **Less determinism on structured boundary I/O** than a direct API/GraphQL client: mitigated by strict-JSON prompts + app-side validation. If a boundary op ever needs hard determinism, a direct Linear API key may be reintroduced for that op only (not adopted now — the user asked to lean on the subscription).
- **Rate limits, not token bills.** A Pass spawns `claude -p` per Signal for enrichment; this consumes subscription rate limit. Fine for a single-user personal tool.
- Tests do **not** invoke live `claude -p` (cost + nondeterminism); the claude-cli adapters are verified by live smoke runs, while the unit suite stays on fixtures/stubs. Pure parts (prompt building, stream-json parsing, JSON extraction/validation) are unit-tested.

## Rejected

- **Anthropic SDK + `ANTHROPIC_API_KEY`** (ADR 0006's choice) — per-token cost the user explicitly wants to avoid; also would require separately re-authenticating MCP from the app.
- **Hosted MCP via `--mcp-config` (re-declaring the OAuth servers)** — a JSON server definition wouldn't carry the existing OAuth tokens; inheriting the CLI's already-connected user-scope servers is simpler and needs no re-auth.
- **Direct provider REST/GraphQL with API keys** — most deterministic, but diverges from "via MCP / via subscription" and reintroduces credential handling. Kept only as a possible per-op fallback.
