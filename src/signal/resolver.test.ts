import { assertEquals } from "@std/assert";
import type { OverlayIssue } from "../overlay/store.ts";
import { propagateState, resolve, statePropagatedToIssues } from "./resolver.ts";

const issue = (overrides: Partial<OverlayIssue> & { linearIssueId: string }): OverlayIssue => ({
  id: overrides.id ?? overrides.linearIssueId,
  identifier: null,
  title: null,
  priority: null,
  labels: [],
  status: null,
  sentryLink: null,
  sentryIssueId: null,
  signalId: null,
  createdAt: "",
  updatedAt: "",
  ...overrides,
});

Deno.test("strong match: two issues with the same sentry id resolve to one Signal wrapping both", () => {
  const { signals } = resolve([
    issue({ linearIssueId: "lin_001", sentryIssueId: "4509876543" }),
    issue({ linearIssueId: "lin_002", sentryIssueId: "4509876543" }),
  ]);

  assertEquals(signals.length, 1);
  assertEquals(signals[0].issues.map((i) => i.linearIssueId).sort(), ["lin_001", "lin_002"]);
  assertEquals(signals[0].isTriageDebt, false);
});

Deno.test("no match: a null sentry id becomes its own standalone Signal flagged as triage debt", () => {
  const { signals } = resolve([
    issue({ linearIssueId: "lin_004", sentryIssueId: null }),
  ]);

  assertEquals(signals.length, 1);
  assertEquals(signals[0].issues.length, 1);
  assertEquals(signals[0].isTriageDebt, true);
});

Deno.test("unique sentry id: its own Signal, not merged with others", () => {
  const { signals } = resolve([
    issue({ linearIssueId: "lin_001", sentryIssueId: "4509876543" }),
    issue({ linearIssueId: "lin_003", sentryIssueId: "4501112223" }),
  ]);

  assertEquals(signals.length, 2);
  const unique = signals.find((s) => s.strongKey === "sentry:4501112223");
  assertEquals(unique?.issues.map((i) => i.linearIssueId), ["lin_003"]);
  assertEquals(unique?.isTriageDebt, false);
});

Deno.test("err toward not-merging: issues not sharing an exact sentry id are NOT merged", () => {
  const { signals } = resolve([
    issue({ linearIssueId: "lin_a", sentryIssueId: "100" }),
    issue({ linearIssueId: "lin_b", sentryIssueId: "200" }),
    issue({ linearIssueId: "lin_c", sentryIssueId: null }),
    issue({ linearIssueId: "lin_d", sentryIssueId: null }),
  ]);

  assertEquals(signals.length, 4);
  for (const s of signals) {
    assertEquals(s.issues.length, 1);
  }
});

Deno.test("propagation: state set on a Signal is reflected for all its underlying Linear Issues", () => {
  const { signals } = resolve([
    issue({ linearIssueId: "lin_001", sentryIssueId: "4509876543" }),
    issue({ linearIssueId: "lin_002", sentryIssueId: "4509876543" }),
  ]);

  const decided = propagateState(signals[0], "actionable");
  const perIssue = statePropagatedToIssues(decided);

  assertEquals(decided.state, "actionable");
  assertEquals(perIssue.get("lin_001"), "actionable");
  assertEquals(perIssue.get("lin_002"), "actionable");
  assertEquals(perIssue.size, 2);
});

Deno.test("resolve is referentially stable: same input keeps the same strong keys (idempotent keying)", () => {
  const input = [
    issue({ linearIssueId: "lin_001", sentryIssueId: "4509876543" }),
    issue({ linearIssueId: "lin_004", sentryIssueId: null }),
  ];
  const first = resolve(input).signals.map((s) => s.strongKey).sort();
  const second = resolve(input).signals.map((s) => s.strongKey).sort();
  assertEquals(first, second);
  assertEquals(first, ["linear:lin_004", "sentry:4509876543"]);
});
