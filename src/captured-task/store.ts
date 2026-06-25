import type { Db } from "../db/index.ts";

// The Captured Task Overlay: staleness-only state for the request stream. By
// construction these rows carry NO Signal and NO Verdict — nothing here touches
// the signal/verdict/enrichment tables. The only attention we track is age:
// created_at + last_touched_at.

export type CapturedTaskStatus = "open" | "closed";

export type CapturedTask = {
  readonly id: string;
  readonly captureId: string;
  readonly linearIssueId: string;
  readonly identifier: string | null;
  readonly title: string;
  readonly body: string | null;
  readonly status: CapturedTaskStatus;
  readonly requestText: string;
  readonly draftedBy: "claude" | "stub";
  readonly createdAt: string;
  readonly lastTouchedAt: string;
  readonly closedAt: string | null;
};

export type NewCapturedTask = {
  readonly id: string;
  readonly captureId: string;
  readonly linearIssueId: string;
  readonly identifier: string | null;
  readonly title: string;
  readonly body: string;
  readonly status: CapturedTaskStatus;
  readonly requestText: string;
  readonly draftedBy: "claude" | "stub";
};

type Row = {
  readonly id: string;
  readonly capture_id: string;
  readonly linear_issue_id: string;
  readonly identifier: string | null;
  readonly title: string;
  readonly body: string | null;
  readonly status: string;
  readonly request_text: string;
  readonly drafted_by: string;
  readonly created_at: string;
  readonly last_touched_at: string;
  readonly closed_at: string | null;
};

const toTask = (row: Row): CapturedTask => ({
  id: row.id,
  captureId: row.capture_id,
  linearIssueId: row.linear_issue_id,
  identifier: row.identifier,
  title: row.title,
  body: row.body,
  status: row.status as CapturedTaskStatus,
  requestText: row.request_text,
  draftedBy: row.drafted_by as "claude" | "stub",
  createdAt: row.created_at,
  lastTouchedAt: row.last_touched_at,
  closedAt: row.closed_at,
});

export const insertCapturedTask = (db: Db, task: NewCapturedTask): CapturedTask => {
  const closedAt = task.status === "closed"
    ? new Date().toISOString()
    : null;
  db.prepare(
    `INSERT INTO captured_task
       (id, capture_id, linear_issue_id, identifier, title, body, status,
        request_text, drafted_by, closed_at)
     VALUES
       (@id, @capture_id, @linear_issue_id, @identifier, @title, @body, @status,
        @request_text, @drafted_by, @closed_at)`,
  ).run({
    id: task.id,
    capture_id: task.captureId,
    linear_issue_id: task.linearIssueId,
    identifier: task.identifier,
    title: task.title,
    body: task.body,
    status: task.status,
    request_text: task.requestText,
    drafted_by: task.draftedBy,
    closed_at: closedAt,
  });
  return getCapturedTask(db, task.id)!;
};

export const getCapturedTask = (db: Db, id: string): CapturedTask | undefined => {
  const row = db.prepare(`SELECT * FROM captured_task WHERE id = ?`).get(id) as Row | undefined;
  return row ? toTask(row) : undefined;
};

export const listCapturedTasks = (db: Db): readonly CapturedTask[] => {
  const rows = db.prepare(`SELECT * FROM captured_task ORDER BY created_at DESC, id`).all() as Row[];
  return rows.map(toTask);
};

export const listOpenCapturedTasks = (db: Db): readonly CapturedTask[] =>
  listCapturedTasks(db).filter((t) => t.status === "open");

// Aging = OPEN and untouched for ≥ thresholdHours (Overlay: "registered N days
// ago, untouched"). Pure age filter; no verdict, no signal involved.
export const listAgingCapturedTasks = (
  db: Db,
  thresholdHours: number,
  now: string = new Date().toISOString(),
): readonly CapturedTask[] => {
  const cutoff = Date.parse(now) - thresholdHours * 3_600_000;
  return listOpenCapturedTasks(db).filter((t) => {
    const touched = Date.parse(t.lastTouchedAt);
    return Number.isFinite(touched) && touched <= cutoff;
  });
};

export const closeCapturedTask = (db: Db, id: string): CapturedTask | undefined => {
  const at = new Date().toISOString();
  db.prepare(
    `UPDATE captured_task SET status = 'closed', closed_at = @at, last_touched_at = @at
     WHERE id = @id`,
  ).run({ id, at });
  return getCapturedTask(db, id);
};

export const touchCapturedTask = (db: Db, id: string): CapturedTask | undefined => {
  db.prepare(
    `UPDATE captured_task SET last_touched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  ).run(id);
  return getCapturedTask(db, id);
};
