import type { OverlayIssue } from "../overlay/store.ts";

export type SignalState = string | null;

export type Signal = {
  readonly strongKey: string;
  readonly isTriageDebt: boolean;
  readonly state: SignalState;
  readonly issues: readonly OverlayIssue[];
};

export type ResolveResult = {
  readonly signals: readonly Signal[];
};

const strongKeyFor = (issue: OverlayIssue): string =>
  issue.sentryIssueId !== null && issue.sentryIssueId.length > 0
    ? `sentry:${issue.sentryIssueId}`
    : `linear:${issue.linearIssueId}`;

const hasStrongMatch = (issue: OverlayIssue): boolean =>
  issue.sentryIssueId !== null && issue.sentryIssueId.length > 0;

const groupByStrongKey = (
  issues: readonly OverlayIssue[],
): ReadonlyMap<string, readonly OverlayIssue[]> => {
  const groups = new Map<string, OverlayIssue[]>();
  for (const issue of issues) {
    const key = strongKeyFor(issue);
    const bucket = groups.get(key);
    if (bucket) bucket.push(issue);
    else groups.set(key, [issue]);
  }
  return groups;
};

const toSignal = (strongKey: string, issues: readonly OverlayIssue[]): Signal => ({
  strongKey,
  isTriageDebt: !issues.some(hasStrongMatch),
  state: null,
  issues,
});

export const resolve = (issues: readonly OverlayIssue[]): ResolveResult => {
  const groups = groupByStrongKey(issues);
  const signals = Array.from(groups, ([strongKey, grouped]) => toSignal(strongKey, grouped));
  return { signals };
};

export const issuesForSignal = (signal: Signal): readonly OverlayIssue[] => signal.issues;

export const propagateState = (signal: Signal, state: SignalState): Signal => ({
  ...signal,
  state,
});

export const statePropagatedToIssues = (
  signal: Signal,
): ReadonlyMap<string, SignalState> =>
  new Map(signal.issues.map((issue) => [issue.linearIssueId, signal.state]));
