export type Config = {
  readonly port: number;
  readonly hostname: string;
  readonly dbPath: string;
  readonly webDir: string;
  readonly passStaleHours: number;
  readonly capturedTaskAgingHours: number;
  readonly linearMcpUrl: string | undefined;
  readonly sentryMcpUrl: string | undefined;
  readonly posthogMcpUrl: string | undefined;
  readonly anthropicApiKey: string | undefined;
};

const num = (value: string | undefined, fallback: number): number => {
  const parsed = value === undefined ? NaN : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const loadConfig = (env: { get(key: string): string | undefined } = Deno.env): Config => ({
  port: num(env.get("PORT"), 8787),
  hostname: env.get("HOST") ?? "127.0.0.1",
  dbPath: env.get("DB_PATH") ?? "./data/overlay.db",
  webDir: env.get("WEB_DIR") ?? "./web/dist",
  passStaleHours: num(env.get("PASS_STALE_HOURS"), 12),
  // A Captured Task untouched for longer than this is "aging" — it surfaces in the
  // Digest going-stale block to nag the lead. Default 72h (3 days).
  capturedTaskAgingHours: num(env.get("CAPTURED_TASK_AGING_HOURS"), 72),
  linearMcpUrl: env.get("LINEAR_MCP_URL") || undefined,
  sentryMcpUrl: env.get("SENTRY_MCP_URL") || undefined,
  posthogMcpUrl: env.get("POSTHOG_MCP_URL") || undefined,
  anthropicApiKey: env.get("ANTHROPIC_API_KEY") || undefined,
});
