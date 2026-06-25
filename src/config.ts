export type AgentMode = "auto" | "stub";

export type Config = {
  readonly port: number;
  readonly hostname: string;
  readonly dbPath: string;
  readonly webDir: string;
  readonly passStaleHours: number;
  readonly capturedTaskAgingHours: number;
  // S13: the `claude -p` wall-clock budget. The live ingest/Pass path does a
  // per-issue MCP loop that routinely exceeds the 120s default and gets SIGTERMed
  // ("exited 143"); a larger budget gives it room. A breach is caught and recorded
  // as a job error, never an uncaught 500. ITM_CLAUDE_TIMEOUT_MS overrides.
  readonly claudeTimeoutMs: number;
  // S16: how many per-Signal enrichment `claude -p` calls a live Pass runs in
  // parallel. Serial (1) burns subscription rate-limit linearly with the backlog
  // and makes a Pass minutes-long; a small cap (2–4) bounds concurrency while
  // respecting rate limits. ITM_PASS_CONCURRENCY overrides; clamped to >= 1.
  readonly passConcurrency: number;
  // ADR 0007: the embedded agent + all MCP boundaries run through the `claude -p`
  // CLI on the user's subscription (no API key, no per-server URLs). Selection is
  // automatic when the `claude` binary is on PATH; `ITM_AGENT=stub` forces the
  // offline fixtures/stubs (tests, CI, no subscription). "auto" picks claude-cli
  // when available, else falls back to fixtures/stubs.
  readonly agentMode: AgentMode;
};

const num = (value: string | undefined, fallback: number): number => {
  const parsed = value === undefined ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const mode = (value: string | undefined): AgentMode =>
  value?.toLowerCase() === "stub" ? "stub" : "auto";

export const loadConfig = (env: { get(key: string): string | undefined } = Deno.env): Config => ({
  port: num(env.get("PORT"), 8787),
  hostname: env.get("HOST") ?? "127.0.0.1",
  dbPath: env.get("DB_PATH") ?? "./data/overlay.db",
  webDir: env.get("WEB_DIR") ?? "./web/dist",
  passStaleHours: num(env.get("PASS_STALE_HOURS"), 12),
  // A Captured Task untouched for longer than this is "aging" — it surfaces in the
  // Digest going-stale block to nag the lead. Default 72h (3 days).
  capturedTaskAgingHours: num(env.get("CAPTURED_TASK_AGING_HOURS"), 72),
  claudeTimeoutMs: num(env.get("ITM_CLAUDE_TIMEOUT_MS"), 600_000),
  passConcurrency: Math.max(1, Math.floor(num(env.get("ITM_PASS_CONCURRENCY"), 3))),
  agentMode: mode(env.get("ITM_AGENT")),
});
