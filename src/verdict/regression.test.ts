import { assert, assertEquals } from "@std/assert";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { loadConfig } from "../config.ts";
import type { CurrentMetrics } from "./engine.ts";
import {
  confirmVerdict,
  getVerdict,
  getVerdictHistory,
  recordProposed,
  reopenAsRegression,
} from "./store.ts";
import { diffSince } from "../overlay/changes.ts";
import { saveEnrichment } from "../enrichment/store.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import { defaultPassDeps, type PassDeps, runPass } from "../pass/orchestrator.ts";

const SIGNAL = "sentry:REG";

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  // The verdict FKs to signal(strong_key); seed the Signal row.
  db.prepare(
    "INSERT INTO signal (strong_key, is_triage_debt, created_at, updated_at) VALUES (?, 0, ?, ?)",
  ).run(SIGNAL, "2026-04-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z");
  return db;
};

// A confirmed dispatched verdict whose dispatch snapshot shows it had gone quiet
// (lastSeen old relative to "now" of the confirm). We backdate by hand so the
// gap > QUIET_GAP_DAYS.
const seedQuietDispatch = (db: ReturnType<typeof openDb>): void => {
  const quiet: CurrentMetrics = {
    events: 12,
    lastSeen: "2026-04-01T00:00:00.000Z",
    fingerprint: "fp-1",
  };
  recordProposed(db, SIGNAL, {
    verdict: "false-positive",
    rationale: "no impact at dispatch",
    basedOn: ["userCount"],
  }, quiet);
  confirmVerdict(db, SIGNAL);
  // Backdate the dispatch-time history rows so the baseline `at` is well after
  // its lastSeen (quiet ~30d before dispatch) — the regression discriminator.
  db.prepare(
    `UPDATE verdict_history SET at = '2026-05-01T00:00:00.000Z' WHERE signal_id = ?`,
  ).run(SIGNAL);
  db.prepare(
    `UPDATE verdict SET proposed_at = '2026-05-01T00:00:00.000Z',
       confirmed_at = '2026-05-01T00:00:00.000Z' WHERE signal_id = ?`,
  ).run(SIGNAL);
};

const recurring: CurrentMetrics = {
  events: 90,
  lastSeen: "2026-06-24T00:00:00.000Z",
  fingerprint: "fp-1",
};

Deno.test("regression: a confirmed false-positive that recurs reopens to proposed + isRegression", () => {
  const db = setup();
  seedQuietDispatch(db);
  assertEquals(getVerdict(db, SIGNAL)?.status, "confirmed");

  const reopened = reopenAsRegression(db, SIGNAL, recurring)!;
  assertEquals(reopened.status, "proposed");
  assertEquals(reopened.isRegression, true);
  assertEquals(reopened.confirmedAt, null);
  // verdict unchanged (the prior decision label is kept; only reopened).
  assertEquals(reopened.verdict, "false-positive");
  db.close();
});

Deno.test("regression: prior decision retained in history (not deleted)", () => {
  const db = setup();
  seedQuietDispatch(db);
  reopenAsRegression(db, SIGNAL, recurring);

  const history = getVerdictHistory(db, SIGNAL);
  // proposed (dispatch) + confirmed (dispatch) + proposed (reopen) = 3.
  assertEquals(history.map((h) => h.status), ["proposed", "confirmed", "proposed"]);
  const confirmed = history.filter((h) => h.status === "confirmed");
  assertEquals(confirmed.length, 1);
  assertEquals(confirmed[0].verdict, "false-positive");
  db.close();
});

Deno.test("regression: NOTHING is written to Linear (no write-back marker)", () => {
  const db = setup();
  seedQuietDispatch(db);
  reopenAsRegression(db, SIGNAL, recurring);
  const markers = (db.prepare(
    "SELECT COUNT(*) AS n FROM writeback WHERE signal_id = ?",
  ).get(SIGNAL) as { n: number }).n;
  assertEquals(markers, 0);
  db.close();
});

Deno.test("regression: idempotent — reopening twice does not re-flag or duplicate history", () => {
  const db = setup();
  seedQuietDispatch(db);
  reopenAsRegression(db, SIGNAL, recurring);
  const afterFirst = getVerdictHistory(db, SIGNAL).length;

  // Second detection on an already-reopened (proposed + isRegression) item.
  reopenAsRegression(db, SIGNAL, { ...recurring, events: 500 });
  const afterSecond = getVerdictHistory(db, SIGNAL).length;
  assertEquals(afterSecond, afterFirst);
  assertEquals(getVerdict(db, SIGNAL)?.isRegression, true);
  db.close();
});

Deno.test("regression: a continuously-active confirmed wontfix does NOT reopen", () => {
  const db = setup();
  // Dispatch while still firing (lastSeen ≈ dispatch time → never went quiet).
  recordProposed(db, SIGNAL, {
    verdict: "wontfix",
    rationale: "known noisy",
    basedOn: ["events"],
  }, { events: 1000, lastSeen: "2026-05-01T00:00:00.000Z", fingerprint: "fp-1" });
  confirmVerdict(db, SIGNAL);
  db.prepare(
    `UPDATE verdict_history SET at = '2026-05-01T00:00:00.000Z' WHERE signal_id = ?`,
  ).run(SIGNAL);

  const after = reopenAsRegression(db, SIGNAL, {
    events: 5000,
    lastSeen: "2026-06-24T00:00:00.000Z",
    fingerprint: "fp-1",
  })!;
  assertEquals(after.status, "confirmed");
  assertEquals(after.isRegression, false);
  db.close();
});

Deno.test("regression: diffSince reports a reopened regression as kind 'regression'", () => {
  const db = setup();
  seedQuietDispatch(db);
  const since = "2026-06-01T00:00:00.000Z";
  reopenAsRegression(db, SIGNAL, recurring);

  const regressions = diffSince(db, since).filter((c) => c.kind === "regression");
  assertEquals(regressions.length, 1);
  assertEquals(regressions[0].signalId, SIGNAL);
  assert(regressions[0].detail.includes("false-positive"));
  db.close();
});

// --- Lifecycle across full Passes -----------------------------------------

const config = loadConfig({ get: () => undefined });

const enrichmentOf = (m: CurrentMetrics): EnrichmentSummary => ({
  signalId: SIGNAL,
  skipped: false,
  reason: null,
  sentry: {
    sentryIssueId: "REG",
    sentryLink: null,
    title: "Boom",
    status: "unresolved",
    category: "error",
    // userCount drives propose(): >0 → actionable. Lets us prove the regression
    // label survives a Pass that WOULD otherwise re-propose 'actionable'.
    userCount: 5,
    events: m.events,
    firstSeen: "2026-03-01T00:00:00.000Z",
    lastSeen: m.lastSeen,
    culprit: null,
    fingerprint: m.fingerprint,
  },
  stacktraceExcerpt: null,
  rootCause: null,
  rootCauseBy: null,
  posthog: null,
  enrichedAt: new Date().toISOString(),
});

// A Pass harness: no-op ingest (Signal already seeded), enrich writes controlled
// metrics, real propose + regression detection from defaultPassDeps.
const passDeps = (metrics: () => CurrentMetrics): PassDeps => ({
  ...defaultPassDeps,
  ingest: () => Promise.resolve(undefined),
  enrich: (db, _c, key) => {
    if (key === SIGNAL) saveEnrichment(db, enrichmentOf(metrics()));
    return Promise.resolve({ enriched: true, skipped: false });
  },
});

Deno.test("lifecycle: reopened regression survives a full runPass (label + rationale kept)", async () => {
  const db = setup();
  seedQuietDispatch(db);
  reopenAsRegression(db, SIGNAL, recurring);
  const before = getVerdict(db, SIGNAL)!;
  assertEquals(before.verdict, "false-positive");

  // A full Pass with strong recurrence metrics that WOULD re-propose 'actionable'.
  await runPass(db, config, passDeps(() => recurring));

  const after = getVerdict(db, SIGNAL)!;
  assertEquals(after.status, "proposed");
  assertEquals(after.isRegression, true);
  assertEquals(after.verdict, "false-positive"); // not clobbered to 'actionable'
  assert(after.rationale?.includes("Recurrence of confirmed false-positive"));
  db.close();
});

Deno.test("lifecycle: re-confirm → quiet → recur again → SECOND reopen to proposed", () => {
  const db = setup();
  seedQuietDispatch(db);
  // First cycle: reopen then human re-confirms (a fresh standing decision).
  reopenAsRegression(db, SIGNAL, recurring);
  const reconfirmed = confirmVerdict(db, SIGNAL)!;
  assertEquals(reconfirmed.status, "confirmed");
  assertEquals(reconfirmed.isRegression, false); // C1: flag cleared on re-confirm

  // Backdate the re-confirm baseline so it reads as quiet again, with a fresh
  // (advanced) lastSeen vs the next recurrence.
  db.prepare(
    `UPDATE verdict_history SET at='2026-07-01T00:00:00.000Z',
       last_seen_at='2026-06-01T00:00:00.000Z' WHERE signal_id=? AND status='confirmed'`,
  ).run(SIGNAL);
  db.prepare(
    `UPDATE verdict SET proposed_at='2026-07-01T00:00:00.000Z',
       confirmed_at='2026-07-01T00:00:00.000Z' WHERE signal_id=?`,
  ).run(SIGNAL);

  // Second quiet→recur cycle (lastSeen advances past the re-confirm dispatch).
  const second = reopenAsRegression(db, SIGNAL, {
    events: 200,
    lastSeen: "2026-08-01T00:00:00.000Z",
    fingerprint: "fp-1",
  })!;
  assertEquals(second.status, "proposed");
  assertEquals(second.isRegression, true);
  db.close();
});

Deno.test("lifecycle: an un-actioned reopened regression is NOT re-reported next Pass", async () => {
  const db = setup();
  seedQuietDispatch(db);
  reopenAsRegression(db, SIGNAL, recurring);
  const reopenAt = getVerdict(db, SIGNAL)!.proposedAt;

  // Simulate the next Pass running after the reopen (watermark at the reopen).
  await runPass(db, config, passDeps(() => recurring));

  // diffSince since the reopen: the still-pending regression must NOT resurface
  // (its proposed_at was not bumped — no re-propose over a pending regression).
  const regressions = diffSince(db, reopenAt).filter((c) => c.kind === "regression");
  assertEquals(regressions.length, 0);
  assertEquals(getVerdict(db, SIGNAL)!.proposedAt, reopenAt); // unchanged
  db.close();
});

Deno.test("changed: re-proposing with moved metrics sets changed; unchanged does not", () => {
  const db = setup();
  const base: CurrentMetrics = {
    events: 50,
    lastSeen: "2026-06-01T00:00:00.000Z",
    fingerprint: "fp-1",
  };
  recordProposed(db, SIGNAL, { verdict: "monitor", rationale: "watch", basedOn: ["events"] }, base);
  // First proposal: no prior snapshot → not changed.
  assertEquals(getVerdict(db, SIGNAL)?.changed, false);

  // Re-propose with same metrics → not changed.
  recordProposed(db, SIGNAL, { verdict: "monitor", rationale: "watch", basedOn: ["events"] }, base);
  assertEquals(getVerdict(db, SIGNAL)?.changed, false);

  // Re-propose with moved metrics → changed.
  recordProposed(db, SIGNAL, { verdict: "monitor", rationale: "watch", basedOn: ["events"] }, {
    ...base,
    events: 300,
  });
  assertEquals(getVerdict(db, SIGNAL)?.changed, true);
  db.close();
});
