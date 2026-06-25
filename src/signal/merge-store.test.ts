import { assertEquals } from "@std/assert";
import type { Db } from "../db/index.ts";
import { openDb } from "../db/index.ts";
import { migrate } from "../db/migrate.ts";
import { resolveAndPersist } from "./store.ts";
import { saveEnrichment } from "../enrichment/store.ts";
import type { EnrichmentSummary } from "../enrichment/summary.ts";
import {
  confirmMergeSuggestion,
  dismissMergeSuggestion,
  listMergeSuggestions,
  recomputeMergeSuggestions,
} from "./merge-store.ts";
import {
  confirmVerdict,
  getVerdict,
  getVerdictHistory,
  recordProposed,
} from "../verdict/store.ts";
import { getMarker, listMarkers, recordMarker } from "../writeback/store.ts";

const setup = () => {
  const db = openDb(":memory:");
  migrate(db);
  return db;
};

const addIssue = (
  db: Db,
  lid: string,
  title: string,
  sentryId: string | null,
): void => {
  db.prepare(
    `INSERT INTO overlay_issue (id, linear_issue_id, title, sentry_issue_id)
     VALUES (@id, @lid, @title, @sid)`,
  ).run({ id: lid, lid, title, sid: sentryId });
};

const enrichment = (
  signalId: string,
  title: string,
  culprit: string | null,
): EnrichmentSummary => ({
  signalId,
  skipped: false,
  reason: null,
  sentry: {
    sentryIssueId: signalId,
    sentryLink: null,
    title,
    status: null,
    category: null,
    userCount: null,
    events: null,
    firstSeen: null,
    lastSeen: null,
    culprit,
    fingerprint: null,
  },
  stacktraceExcerpt: null,
  rootCause: null,
  rootCauseBy: null,
  posthog: null,
  enrichedAt: "2026-06-25T00:00:00.000Z",
});

Deno.test("recompute stores a pending suggestion for a weak match; structural grouping unchanged", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError cannot read property foo of undefined", null);
  addIssue(db, "lin_b", "TypeError cannot read property foo of undefined", null);
  resolveAndPersist(db);

  const before = db.prepare("SELECT COUNT(*) AS n FROM signal").get() as { n: number };
  assertEquals(before.n, 2); // two distinct Signals — never merged by resolve()

  const pending = recomputeMergeSuggestions(db);
  assertEquals(pending.length, 1);
  assertEquals(pending[0].signalKeys, ["linear:lin_a", "linear:lin_b"]);
  assertEquals(pending[0].status, "pending");

  // Still two Signals — a suggestion does NOT merge.
  const after = db.prepare("SELECT COUNT(*) AS n FROM signal").get() as { n: number };
  assertEquals(after.n, 2);
  db.close();
});

Deno.test("recompute is idempotent: the same pair is not suggested twice", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError cannot read property foo of undefined", null);
  addIssue(db, "lin_b", "TypeError cannot read property foo of undefined", null);
  resolveAndPersist(db);

  recomputeMergeSuggestions(db);
  recomputeMergeSuggestions(db);
  recomputeMergeSuggestions(db);

  const all = listMergeSuggestions(db);
  assertEquals(all.length, 1);
  db.close();
});

Deno.test("confirm collapses two Signals into one Triage Item; decision propagates to all issues", () => {
  const db = setup();
  // Two Sentry-keyed Signals with same exception + culprit (weak match).
  addIssue(db, "lin_a", "TypeError in run handler", "100");
  addIssue(db, "lin_b", "TypeError in save handler", "200");
  resolveAndPersist(db);
  saveEnrichment(db, enrichment("sentry:100", "TypeError in run handler", "app/run.ts"));
  saveEnrichment(db, enrichment("sentry:200", "TypeError in save handler", "app/run.ts"));

  const [suggestion] = recomputeMergeSuggestions(db);
  assertEquals(suggestion.signalKeys, ["sentry:100", "sentry:200"]);

  const outcome = confirmMergeSuggestion(db, suggestion.id)!;
  assertEquals(outcome.suggestion.status, "confirmed");

  // Exactly one of the two Signals survives.
  const survivors = db.prepare(
    "SELECT strong_key FROM signal WHERE strong_key IN ('sentry:100','sentry:200')",
  ).all() as { strong_key: string }[];
  assertEquals(survivors.length, 1);
  assertEquals(survivors[0].strong_key, outcome.survivor);

  // Both issues now point at the survivor → one Triage Item.
  const issues = db.prepare(
    "SELECT signal_id FROM overlay_issue WHERE linear_issue_id IN ('lin_a','lin_b')",
  ).all() as { signal_id: string }[];
  assertEquals(issues.every((i) => i.signal_id === outcome.survivor), true);

  // A verdict on the merged Signal propagates to ALL its (now two) Linear Issues.
  recordProposed(db, outcome.survivor, {
    verdict: "actionable",
    rationale: "merged",
    basedOn: [],
  });
  confirmVerdict(db, outcome.survivor);
  const v = getVerdict(db, outcome.survivor)!;
  assertEquals(v.status, "confirmed");
  const merged = db.prepare(
    "SELECT linear_issue_id FROM overlay_issue WHERE signal_id = ?",
  ).all(outcome.survivor) as { linear_issue_id: string }[];
  assertEquals(merged.map((i) => i.linear_issue_id).sort(), ["lin_a", "lin_b"]);
  db.close();
});

Deno.test("confirm is idempotent: a second confirm is a no-op (no further collapse)", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError in run handler", "100");
  addIssue(db, "lin_b", "TypeError in save handler", "200");
  resolveAndPersist(db);
  saveEnrichment(db, enrichment("sentry:100", "TypeError in run handler", "app/run.ts"));
  saveEnrichment(db, enrichment("sentry:200", "TypeError in save handler", "app/run.ts"));
  const [s] = recomputeMergeSuggestions(db);

  const first = confirmMergeSuggestion(db, s.id)!;
  const second = confirmMergeSuggestion(db, s.id)!;
  assertEquals(second.movedIssues, 0); // nothing left to move
  assertEquals(second.alreadyDecided, true); // explicit flag, not empty sentinels
  assertEquals(second.survivor, first.survivor); // returns the recorded pair
  assertEquals(second.absorbed, first.absorbed);
  assertEquals(second.suggestion.status, "confirmed");
  const signals = db.prepare("SELECT COUNT(*) AS n FROM signal").get() as { n: number };
  assertEquals(signals.n, 1);
  // first really did the collapse
  assertEquals(first.movedIssues >= 1, true);
  assertEquals(first.alreadyDecided, false);
  db.close();
});

Deno.test("dismiss keeps the two Signals separate; pair not re-suggested", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError cannot read property foo of undefined", null);
  addIssue(db, "lin_b", "TypeError cannot read property foo of undefined", null);
  resolveAndPersist(db);
  const [s] = recomputeMergeSuggestions(db);

  const dismissed = dismissMergeSuggestion(db, s.id)!;
  assertEquals(dismissed.status, "dismissed");

  // Both Signals survive.
  const signals = db.prepare("SELECT COUNT(*) AS n FROM signal").get() as { n: number };
  assertEquals(signals.n, 2);

  // Recompute does not resurface the dismissed pair.
  const pending = recomputeMergeSuggestions(db);
  assertEquals(pending.length, 0);
  db.close();
});

// C1 regression: the merge must SURVIVE a re-resolve / Pass. resolve() regroups by
// intrinsic key and ignores signal_id, so without the alias canonicalization the
// absorbed Signal would be re-created and the merge silently undone.
Deno.test("merge is DURABLE: still ONE Triage Item after re-resolving (full Pass)", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError in run handler", "100");
  addIssue(db, "lin_b", "TypeError in save handler", "200");
  resolveAndPersist(db);
  saveEnrichment(db, enrichment("sentry:100", "TypeError in run handler", "app/run.ts"));
  saveEnrichment(db, enrichment("sentry:200", "TypeError in save handler", "app/run.ts"));
  const [s] = recomputeMergeSuggestions(db);
  const outcome = confirmMergeSuggestion(db, s.id)!;

  // Re-resolve repeatedly — mimics the resolve step every ingest/Pass runs.
  resolveAndPersist(db);
  resolveAndPersist(db);

  // The absorbed Signal stays folded: exactly one of the pair survives.
  const survivors = db.prepare(
    "SELECT strong_key FROM signal WHERE strong_key IN ('sentry:100','sentry:200')",
  ).all() as { strong_key: string }[];
  assertEquals(survivors.length, 1);
  assertEquals(survivors[0].strong_key, outcome.survivor);

  // Both issues still point at the survivor → one Triage Item, durably.
  const issues = db.prepare(
    "SELECT signal_id FROM overlay_issue WHERE linear_issue_id IN ('lin_a','lin_b')",
  ).all() as { signal_id: string }[];
  assertEquals(issues.every((i) => i.signal_id === outcome.survivor), true);
  db.close();
});

// C2 regression: confirming a merge must NOT discard the absorbed side's confirmed
// verdict, its history, or its write-back idempotency marker (ADR 0002).
Deno.test("merge loses NOTHING: absorbed confirmed verdict + history + writeback marker survive", () => {
  const db = setup();
  addIssue(db, "lin_a", "TypeError in run handler", "100"); // survivor side, no verdict
  addIssue(db, "lin_b", "TypeError in save handler", "200"); // absorbed side, decided
  resolveAndPersist(db);
  saveEnrichment(db, enrichment("sentry:100", "TypeError in run handler", "app/run.ts"));
  saveEnrichment(db, enrichment("sentry:200", "TypeError in save handler", "app/run.ts"));

  // Absorbed Signal has a CONFIRMED actionable verdict already written back.
  recordProposed(db, "sentry:200", {
    verdict: "actionable",
    rationale: "investigate",
    basedOn: [],
  });
  confirmVerdict(db, "sentry:200");
  recordMarker(db, {
    signalId: "sentry:200",
    linearIssueId: "lin_b",
    verdict: "actionable",
    contentHash: "hash-b",
    commentId: "cmt-1",
    statusWritten: "Todo",
    writtenBackAt: "2026-06-25T00:00:00Z",
  });

  const [s] = recomputeMergeSuggestions(db);
  // Survivor is sentry:100 (lexically smaller; both are sentry: keys).
  const outcome = confirmMergeSuggestion(db, s.id)!;
  assertEquals(outcome.survivor, "sentry:100");
  assertEquals(outcome.absorbed, "sentry:200");

  // The absorbed confirmed verdict carried over to the survivor — not discarded.
  assertEquals(outcome.verdictCarriedOver, true);
  const carried = getVerdict(db, "sentry:100")!;
  assertEquals(carried.status, "confirmed");
  assertEquals(carried.verdict, "actionable");
  // No verdict left dangling on the absorbed key.
  assertEquals(getVerdict(db, "sentry:200"), undefined);

  // History retained (re-pointed to the survivor): includes the confirm entry.
  const history = getVerdictHistory(db, "sentry:100");
  assertEquals(history.some((h) => h.status === "confirmed"), true);
  assertEquals(getVerdictHistory(db, "sentry:200").length, 0);

  // Write-back marker preserved (re-pointed), so the issue is NOT re-posted.
  const marker = getMarker(db, "sentry:100", "lin_b");
  assertEquals(marker?.contentHash, "hash-b");
  assertEquals(marker?.commentId, "cmt-1");
  assertEquals(getMarker(db, "sentry:200", "lin_b"), undefined);
  assertEquals(listMarkers(db, "sentry:100").length, 1);

  // And it stays consistent across a re-resolve.
  resolveAndPersist(db);
  assertEquals(getVerdict(db, "sentry:100")?.status, "confirmed");
  assertEquals(getMarker(db, "sentry:100", "lin_b")?.contentHash, "hash-b");
  db.close();
});
