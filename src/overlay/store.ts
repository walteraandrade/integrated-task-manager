import type { Db } from "../db/index.ts";
import type { RawLinearIssue } from "../linear/port.ts";

export type OverlayIssue = {
  readonly id: string;
  readonly linearIssueId: string;
  readonly identifier: string | null;
  readonly title: string | null;
  readonly priority: number | null;
  readonly labels: readonly string[];
  readonly status: string | null;
  readonly sentryLink: string | null;
  readonly sentryIssueId: string | null;
  readonly signalId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

type OverlayRow = {
  readonly id: string;
  readonly linear_issue_id: string;
  readonly identifier: string | null;
  readonly title: string | null;
  readonly priority: number | null;
  readonly labels: string | null;
  readonly status: string | null;
  readonly sentry_link: string | null;
  readonly sentry_issue_id: string | null;
  readonly signal_id: string | null;
  readonly linear_created_at: string | null;
  readonly linear_updated_at: string | null;
};

const toOverlayIssue = (row: OverlayRow): OverlayIssue => ({
  id: row.id,
  linearIssueId: row.linear_issue_id,
  identifier: row.identifier,
  title: row.title,
  priority: row.priority,
  labels: row.labels ? (JSON.parse(row.labels) as string[]) : [],
  status: row.status,
  sentryLink: row.sentry_link,
  sentryIssueId: row.sentry_issue_id,
  signalId: row.signal_id,
  createdAt: row.linear_created_at ?? "",
  updatedAt: row.linear_updated_at ?? "",
});

const UPSERT_SQL = `
  INSERT INTO overlay_issue (
    id, linear_issue_id, identifier, title, priority, labels, status,
    sentry_link, sentry_issue_id, linear_created_at, linear_updated_at, raw, seen_at
  ) VALUES (
    @id, @linear_issue_id, @identifier, @title, @priority, @labels, @status,
    @sentry_link, @sentry_issue_id, @linear_created_at, @linear_updated_at, @raw,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
  ON CONFLICT (linear_issue_id) DO UPDATE SET
    identifier        = excluded.identifier,
    title             = excluded.title,
    priority          = excluded.priority,
    labels            = excluded.labels,
    status            = excluded.status,
    sentry_link       = excluded.sentry_link,
    sentry_issue_id   = excluded.sentry_issue_id,
    linear_created_at = excluded.linear_created_at,
    linear_updated_at = excluded.linear_updated_at,
    raw               = excluded.raw,
    updated_at        = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    seen_at           = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
`;

export const upsertOverlayIssue = (db: Db, issue: RawLinearIssue): void => {
  db.prepare(UPSERT_SQL).run({
    id: issue.id,
    linear_issue_id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    priority: issue.priority,
    labels: JSON.stringify(issue.labels),
    status: issue.status,
    sentry_link: issue.sentryLink ?? null,
    sentry_issue_id: issue.sentryIssueId ?? null,
    linear_created_at: issue.createdAt,
    linear_updated_at: issue.updatedAt,
    raw: JSON.stringify(issue),
  });
};

export const listOverlayIssues = (db: Db): readonly OverlayIssue[] => {
  const rows = db.prepare(
    `SELECT id, linear_issue_id, identifier, title, priority, labels, status,
            sentry_link, sentry_issue_id, signal_id, linear_created_at, linear_updated_at
     FROM overlay_issue
     ORDER BY linear_updated_at DESC`,
  ).all() as OverlayRow[];
  return rows.map(toOverlayIssue);
};

export const countOverlayIssues = (db: Db): number => {
  const row = db.prepare("SELECT COUNT(*) AS n FROM overlay_issue").get() as { n: number };
  return row.n;
};
