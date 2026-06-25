import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChatPanel } from "../chat/ChatPanel";

type OverlayIssue = {
  id: string;
  identifier: string | null;
  title: string | null;
  priority: number | null;
  sentryLink: string | null;
  sentryIssueId: string | null;
  status: string | null;
  signalId: string | null;
};

type SentryMetrics = {
  sentryIssueId: string;
  sentryLink: string | null;
  title: string;
  status: string | null;
  category: string | null;
  userCount: number | null;
  events: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
  culprit: string | null;
  fingerprint: string | null;
};

type PostHogImpactSummary = {
  occurrences: number | null;
  users: number | null;
  sessions: number | null;
  firstSeen: string | null;
  lastSeen: string | null;
};

type EnrichmentSummary = {
  signalId: string;
  skipped: boolean;
  reason: string | null;
  sentry: SentryMetrics | null;
  stacktraceExcerpt: string | null;
  rootCause: string | null;
  rootCauseBy: "claude" | "stub" | null;
  posthog: PostHogImpactSummary | null;
  enrichedAt: string;
};

type VerdictState = {
  verdict: string;
  status: "proposed" | "confirmed";
  proposedAt: string;
  confirmedAt: string | null;
  rationale: string | null;
};

type WriteBackMarker = {
  signalId: string;
  linearIssueId: string;
  verdict: string;
  contentHash: string;
  commentId: string | null;
  statusWritten: string | null;
  writtenBackAt: string;
};

type TriageItem = {
  signalId: string;
  strongKey: string;
  isTriageDebt: boolean;
  state: string | null;
  owner: string | null;
  issues: OverlayIssue[];
  enrichment: EnrichmentSummary | null;
  verdict: VerdictState | null;
  writeBack: WriteBackMarker[];
};

type PassRecord = {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: "success" | "failed";
  counts: { signals: number; enriched: number; proposed: number; changes: number };
  summary: string | null;
  error: string | null;
};

type DigestEntry = {
  signalId: string;
  strongKey: string;
  reason: string;
  detail: string;
  isRegression: boolean;
  score: number;
};

type DigestBlock = {
  key: "needs-decision" | "changed" | "going-stale";
  title: string;
  entries: DigestEntry[];
};

type Digest = {
  blocks: DigestBlock[];
  generatedAt: string;
  decisionCount: number;
};

type JobStatus = {
  state: "idle" | "running" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  lastError: string | null;
};

type Jobs = { ingest: JobStatus; pass: JobStatus };

type DigestResponse = {
  digest: Digest;
  triageItems: TriageItem[];
  lastPass: PassRecord | null;
  jobs: Jobs;
};

type CaptureScope = "trivial" | "larger";

type CapturedTask = {
  id: string;
  captureId: string;
  linearIssueId: string;
  identifier: string | null;
  title: string;
  body: string | null;
  status: "open" | "closed";
  requestText: string;
  draftedBy: "claude" | "stub";
  createdAt: string;
  lastTouchedAt: string;
  closedAt: string | null;
};

type CaptureResult = {
  captureId: string;
  scope: CaptureScope;
  draftedBy: "claude" | "stub";
  tasks: CapturedTask[];
};

type CapturedTasksResponse = { capturedTasks: CapturedTask[] };

type TriggerResult = { status: string; job: JobStatus };

const fetchDigest = async (): Promise<DigestResponse> => {
  const res = await fetch("/api/digest");
  if (!res.ok) throw new Error(`digest failed: ${res.status}`);
  return res.json();
};

// S13: ingest/pass are non-blocking — the POST returns 202 immediately and the
// work runs server-side. The button's "running…" state is driven by the polled
// job status (see DigestRoute), not by this mutation's promise.
const runIngest = async (): Promise<TriggerResult> => {
  const res = await fetch("/api/ingest", { method: "POST" });
  if (!res.ok) throw new Error(`ingest failed: ${res.status}`);
  return res.json();
};

const runPass = async (): Promise<TriggerResult> => {
  const res = await fetch("/api/pass", { method: "POST" });
  if (!res.ok) throw new Error(`pass failed: ${res.status}`);
  return res.json();
};

const runEnrich = async (signalKey: string): Promise<EnrichmentSummary> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/enrich`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`enrich failed: ${res.status}`);
  return res.json();
};

const runPropose = async (signalKey: string): Promise<VerdictState> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/propose`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`propose failed: ${res.status}`);
  return res.json();
};

const runConfirm = async (signalKey: string): Promise<VerdictState & { writeBack: unknown }> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/confirm`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`confirm failed: ${res.status}`);
  return res.json();
};

const OVERRIDE_VERDICTS = [
  "actionable",
  "false-positive",
  "stale",
  "monitor",
  "wontfix",
  "needs-info",
] as const;

const overrideVerdict = async (
  signalKey: string,
  verdict: string,
  rationale: string,
): Promise<VerdictState> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/verdict`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ verdict, rationale: rationale.trim() || undefined }),
    },
  );
  if (!res.ok) throw new Error(`override failed: ${res.status}`);
  return res.json();
};

const setOwner = async (
  signalKey: string,
  owner: string | null,
): Promise<unknown> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/owner`,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ owner }),
    },
  );
  if (!res.ok) throw new Error(`set owner failed: ${res.status}`);
  return res.json();
};

const fetchCapturedTasks = async (): Promise<CapturedTasksResponse> => {
  const res = await fetch("/api/captured-tasks");
  if (!res.ok) throw new Error(`captured tasks failed: ${res.status}`);
  return res.json();
};

const runCapture = async (
  input: { text: string; scope: CaptureScope },
): Promise<CaptureResult> => {
  const res = await fetch("/api/captured-tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`capture failed: ${res.status}`);
  return res.json();
};

const closeCapturedTask = async (id: string): Promise<CapturedTask> => {
  const res = await fetch(`/api/captured-tasks/${encodeURIComponent(id)}/close`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`close failed: ${res.status}`);
  return res.json();
};

const runBatchConfirm = async (signalKeys: string[]): Promise<unknown> => {
  const res = await fetch("/api/triage-items/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signalKeys }),
  });
  if (!res.ok) throw new Error(`batch confirm failed: ${res.status}`);
  return res.json();
};

const priorityLabel = (p: number | null): string =>
  p === null || p === 0 ? "—" : `P${p}`;

const metric = (n: number | null): string => (n === null ? "—" : String(n));

function EnrichmentDetail({ enrichment }: { enrichment: EnrichmentSummary }) {
  if (enrichment.skipped) {
    return (
      <div style={{ marginTop: 8, fontStyle: "italic", color: "#666" }}>
        Not enriched — {enrichment.reason}
      </div>
    );
  }
  const s = enrichment.sentry;
  return (
    <div style={{ marginTop: 8, borderTop: "1px dashed #ccc", paddingTop: 8 }}>
      {s && (
        <p style={{ margin: "4px 0" }}>
          <strong>Sentry:</strong> {s.title} · users {metric(s.userCount)} · events{" "}
          {metric(s.events)} · last seen {s.lastSeen ?? "—"}
          {s.culprit ? ` · ${s.culprit}` : ""}
        </p>
      )}
      {enrichment.posthog && (
        <p style={{ margin: "4px 0" }}>
          <strong>PostHog impact:</strong> occurrences{" "}
          {metric(enrichment.posthog.occurrences)} · users{" "}
          {metric(enrichment.posthog.users)} · sessions{" "}
          {metric(enrichment.posthog.sessions)}
        </p>
      )}
      {enrichment.rootCause && (
        <p style={{ margin: "4px 0" }}>
          <strong>Root cause</strong> ({enrichment.rootCauseBy}): {enrichment.rootCause}
        </p>
      )}
      {enrichment.stacktraceExcerpt && (
        <details>
          <summary>Stacktrace excerpt</summary>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
            {enrichment.stacktraceExcerpt}
          </pre>
        </details>
      )}
    </div>
  );
}

function VerdictPanel({ verdict }: { verdict: VerdictState }) {
  const confirmed = verdict.status === "confirmed";
  return (
    <div
      style={{
        marginTop: 8,
        padding: 8,
        borderRadius: 4,
        background: confirmed ? "#e6f4ea" : "#fff7e6",
        border: `1px solid ${confirmed ? "#9bce9b" : "#e6c875"}`,
      }}
    >
      <strong>
        {confirmed ? "Confirmed" : "Proposed"} verdict: {verdict.verdict}
      </strong>
      {verdict.rationale && (
        <p style={{ margin: "4px 0 0", fontSize: 13, color: "#444" }}>{verdict.rationale}</p>
      )}
    </div>
  );
}

// Lead-only manual override. UNLIKE Owner, this IS a re-triage: it records a
// human-authored PROPOSED verdict and resets any prior confirm to proposed.
// "duplicate" is intentionally NOT offered (structural via the Signal model).
// No write-back here — the lead still Confirms.
function OverrideControl({ item }: { item: TriageItem }) {
  const queryClient = useQueryClient();
  const [verdict, setVerdict] = useState<string>(item.verdict?.verdict ?? "actionable");
  const [rationale, setRationale] = useState("");
  const override = useMutation({
    mutationFn: () => overrideVerdict(item.signalId, verdict, rationale),
    onSuccess: () => {
      setRationale("");
      queryClient.invalidateQueries({ queryKey: ["digest"] });
    },
  });

  return (
    <div
      style={{
        marginTop: 8,
        display: "flex",
        gap: 6,
        alignItems: "center",
        flexWrap: "wrap",
        fontSize: 13,
      }}
    >
      <strong>Override verdict:</strong>
      <select value={verdict} onChange={(e) => setVerdict(e.target.value)}>
        {OVERRIDE_VERDICTS.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      <input
        type="text"
        value={rationale}
        placeholder="rationale (optional)"
        onChange={(e) => setRationale(e.target.value)}
        style={{ flex: 1, minWidth: 140 }}
      />
      <button onClick={() => override.mutate()} disabled={override.isPending}>
        {override.isPending ? "Saving…" : "Set verdict"}
      </button>
      {override.isError && <span role="alert">Override failed: {String(override.error)}</span>}
    </div>
  );
}

// Owner is a SEPARATE axis from the Verdict, meaningful only on `actionable`
// items and set ONLY by the lead. Changing it is not a re-triage.
function OwnerControl({ item }: { item: TriageItem }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["digest"] });
  const [draft, setDraft] = useState(item.owner ?? "");
  const assign = useMutation({
    mutationFn: (owner: string | null) => setOwner(item.signalId, owner),
    onSuccess: invalidate,
  });

  return (
    <div
      style={{
        marginTop: 8,
        display: "flex",
        gap: 6,
        alignItems: "center",
        fontSize: 13,
      }}
    >
      <strong>Owner:</strong>
      <span>{item.owner ?? "unassigned"}</span>
      <input
        type="text"
        value={draft}
        placeholder="assignee"
        onChange={(e) => setDraft(e.target.value)}
        style={{ marginLeft: "auto" }}
      />
      <button
        onClick={() => assign.mutate(draft.trim() ? draft.trim() : null)}
        disabled={assign.isPending}
      >
        {assign.isPending ? "Saving…" : "Set owner"}
      </button>
      {item.owner && (
        <button
          onClick={() => {
            setDraft("");
            assign.mutate(null);
          }}
          disabled={assign.isPending}
        >
          Clear
        </button>
      )}
      {assign.isError && <span role="alert">Owner failed: {String(assign.error)}</span>}
    </div>
  );
}

// The request stream (S11). The lead captures an external request as free text and
// indicates scope (trivial vs larger — the lead is in control). Claude drafts the
// resulting Linear Issue(s); trivial is created AND closed at once, larger
// graduates into several. Captured Tasks carry NO Signal and NO Verdict.
function CaptureForm() {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [scope, setScope] = useState<CaptureScope>("trivial");
  const capture = useMutation({
    mutationFn: () => runCapture({ text: text.trim(), scope }),
    onSuccess: () => {
      setText("");
      queryClient.invalidateQueries({ queryKey: ["captured-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["digest"] });
    },
  });

  return (
    <section style={{ border: "1px solid #ddd", borderRadius: 6, padding: 12, margin: "12px 0" }}>
      <h2 style={{ fontSize: 15, margin: "0 0 6px" }}>Capture a request</h2>
      <p style={{ margin: "0 0 8px", fontSize: 12, color: "#666" }}>
        Manual capture only — Claude drafts the Linear Issue(s). No Signal, no Verdict.
      </p>
      <textarea
        value={text}
        placeholder="e.g. rotate the prod DB password"
        onChange={(e) => setText(e.target.value)}
        rows={3}
        style={{ width: "100%", boxSizing: "border-box", fontFamily: "inherit" }}
      />
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
        <label>
          <input
            type="radio"
            name="scope"
            checked={scope === "trivial"}
            onChange={() => setScope("trivial")}
          />{" "}
          Trivial (create + close at once)
        </label>
        <label>
          <input
            type="radio"
            name="scope"
            checked={scope === "larger"}
            onChange={() => setScope("larger")}
          />{" "}
          Larger (graduate into several issues)
        </label>
        <button
          style={{ marginLeft: "auto" }}
          onClick={() => capture.mutate()}
          disabled={capture.isPending || text.trim().length === 0}
        >
          {capture.isPending ? "Capturing…" : "Capture"}
        </button>
      </div>
      {capture.isError && <p role="alert">Capture failed: {String(capture.error)}</p>}
      {capture.isSuccess && (
        <div style={{ marginTop: 8, fontSize: 13 }}>
          <strong>Drafted by {capture.data.draftedBy}</strong> — created{" "}
          {capture.data.tasks.length}{" "}
          {capture.data.tasks.length === 1 ? "issue" : "issues"}
          {capture.data.scope === "trivial" ? " (closed)" : ""}:
          <ul style={{ margin: "4px 0 0" }}>
            {capture.data.tasks.map((t) => (
              <li key={t.id}>
                {t.identifier ?? t.linearIssueId} — {t.title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function CapturedTaskList() {
  const queryClient = useQueryClient();
  const tasks = useQuery({ queryKey: ["captured-tasks"], queryFn: fetchCapturedTasks });
  const close = useMutation({
    mutationFn: (id: string) => closeCapturedTask(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["captured-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["digest"] });
    },
  });

  const list = tasks.data?.capturedTasks ?? [];
  if (list.length === 0) return null;

  return (
    <section style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 15, margin: "0 0 6px" }}>Captured Tasks ({list.length})</h2>
      <table>
        <thead>
          <tr>
            <th>Issue</th>
            <th>Title</th>
            <th>Status</th>
            <th>Registered</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((t) => (
            <tr key={t.id}>
              <td>{t.identifier ?? t.linearIssueId}</td>
              <td>{t.title}</td>
              <td>{t.status}</td>
              <td>{new Date(t.createdAt).toLocaleString()}</td>
              <td>
                {t.status === "open" && (
                  <button onClick={() => close.mutate(t.id)} disabled={close.isPending}>
                    Close
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function TriageItemCard(
  { item, selected, onToggleSelect }: {
    item: TriageItem;
    selected: boolean;
    onToggleSelect: () => void;
  },
) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["digest"] });
  const [chatOpen, setChatOpen] = useState(false);
  const enrich = useMutation({ mutationFn: () => runEnrich(item.signalId), onSuccess: invalidate });
  const propose = useMutation({
    mutationFn: () => runPropose(item.signalId),
    onSuccess: invalidate,
  });
  const confirm = useMutation({
    mutationFn: () => runConfirm(item.signalId),
    onSuccess: invalidate,
  });

  const canConfirm = item.verdict?.status === "proposed";

  return (
    <article style={{ border: "1px solid #ccc", borderRadius: 6, padding: 12, marginBottom: 12 }}>
      <header style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <input
          type="checkbox"
          checked={selected}
          disabled={!canConfirm}
          onChange={onToggleSelect}
          title={canConfirm ? "Select for batch confirm" : "No proposed verdict to confirm"}
        />
        <strong>Signal {item.strongKey}</strong>
        <span>· {item.issues.length} Linear {item.issues.length === 1 ? "issue" : "issues"}</span>
        {item.isTriageDebt && (
          <mark title="No strong match — surfaced as triage debt, not hidden">triage debt</mark>
        )}
        <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
          <button onClick={() => enrich.mutate()} disabled={enrich.isPending}>
            {enrich.isPending ? "Enriching…" : "Enrich"}
          </button>
          <button
            onClick={() => propose.mutate()}
            disabled={propose.isPending || !item.enrichment}
            title={item.enrichment ? "" : "Enrich first"}
          >
            {propose.isPending ? "Proposing…" : "Propose verdict"}
          </button>
          {canConfirm && (
            <button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
              {confirm.isPending ? "Confirming…" : "Confirm"}
            </button>
          )}
          <button onClick={() => setChatOpen((o) => !o)}>
            {chatOpen ? "Close chat" : "Deep-dive chat"}
          </button>
        </span>
      </header>
      <table>
        <thead>
          <tr>
            <th>Identifier</th>
            <th>Title</th>
            <th>Priority</th>
            <th>Status</th>
            <th>Sentry</th>
          </tr>
        </thead>
        <tbody>
          {item.issues.map((issue) => (
            <tr key={issue.id}>
              <td>{issue.identifier ?? issue.id}</td>
              <td>{issue.title}</td>
              <td>{priorityLabel(issue.priority)}</td>
              <td>{issue.status ?? "—"}</td>
              <td>
                {issue.sentryLink
                  ? <a href={issue.sentryLink} target="_blank" rel="noreferrer">linked</a>
                  : "none"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {enrich.isError && <p role="alert">Enrich failed: {String(enrich.error)}</p>}
      {propose.isError && <p role="alert">Propose failed: {String(propose.error)}</p>}
      {confirm.isError && <p role="alert">Confirm failed: {String(confirm.error)}</p>}
      {item.enrichment && <EnrichmentDetail enrichment={item.enrichment} />}
      {item.verdict && <VerdictPanel verdict={item.verdict} />}
      <OverrideControl item={item} />
      {item.verdict?.verdict === "actionable" && <OwnerControl item={item} />}
      {item.writeBack.length > 0 && (
        <div style={{ marginTop: 6, fontSize: 12, color: "#1a7f37" }}>
          ✓ Written back to Linear ({item.writeBack.length}{" "}
          {item.writeBack.length === 1 ? "issue" : "issues"}) ·{" "}
          {new Date(item.writeBack[0].writtenBackAt).toLocaleString()}
        </div>
      )}
      {chatOpen && <ChatPanel signalKey={item.signalId} strongKey={item.strongKey} />}
    </article>
  );
}

const reasonLabel = (reason: string): string =>
  ({
    "proposed": "confirm proposed verdict",
    "regression-reopen": "re-confirm — regression",
    "merge-suggestion": "review merge suggestion",
    "new": "new Signal",
    "escalated": "escalated",
    "regression": "regression",
    "stuck-proposed": "stuck in proposed",
    "approaching-sla": "approaching SLA",
    "aging-captured-task": "aging task",
  })[reason] ?? reason;

function DigestEntryRow({ entry }: { entry: DigestEntry }) {
  return (
    <li style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "4px 0" }}>
      <strong>{entry.strongKey}</strong>
      {entry.isRegression && (
        <mark style={{ background: "#fde2e2", color: "#a11" }} title="Regression — re-confirm">
          regression
        </mark>
      )}
      <span style={{ fontSize: 13, color: "#555" }}>{entry.detail}</span>
      <span style={{ marginLeft: "auto", fontSize: 11, color: "#999" }}>
        {reasonLabel(entry.reason)} · {entry.score.toFixed(2)}
      </span>
    </li>
  );
}

function DigestWorklist({ digest }: { digest: Digest }) {
  return (
    <div style={{ margin: "12px 0" }}>
      {digest.blocks.map((block) => (
        <section
          key={block.key}
          style={{ border: "1px solid #ddd", borderRadius: 6, padding: 12, marginBottom: 12 }}
        >
          <h2 style={{ fontSize: 15, margin: "0 0 6px" }}>
            {block.title} ({block.entries.length})
            {block.key === "needs-decision" && digest.decisionCount > 0 &&
              ` · ${digest.decisionCount} to decide`}
          </h2>
          {block.entries.length === 0
            ? <p style={{ margin: 0, color: "#999", fontSize: 13 }}>Nothing here.</p>
            : (
              <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {block.entries.map((e) => (
                  <DigestEntryRow key={`${block.key}:${e.signalId}:${e.reason}`} entry={e} />
                ))}
              </ol>
            )}
        </section>
      ))}
    </div>
  );
}

export function DigestRoute() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["digest"] });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // S13: poll while either background job is running so the UI tracks the job
  // status (not the trigger's promise). On completion the next poll returns the
  // fresh results and the running flag clears — no permanently-stuck button.
  const digest = useQuery({
    queryKey: ["digest"],
    queryFn: fetchDigest,
    refetchInterval: (query) => {
      const j = query.state.data?.jobs;
      return j && (j.ingest.state === "running" || j.pass.state === "running") ? 1500 : false;
    },
  });

  const ingestRunning = digest.data?.jobs.ingest.state === "running";
  const passRunning = digest.data?.jobs.pass.state === "running";
  const ingestError = digest.data?.jobs.ingest.lastError ?? null;
  const passError = digest.data?.jobs.pass.lastError ?? null;

  // Fire-and-forget triggers: the 202 returns at once and polling takes over.
  const ingest = useMutation({ mutationFn: runIngest, onSuccess: invalidate });
  const pass = useMutation({ mutationFn: runPass, onSuccess: invalidate });

  const triageItems = digest.data?.triageItems ?? [];
  const worklist = digest.data?.digest ?? null;
  const lastPass = digest.data?.lastPass ?? null;
  const confirmable = triageItems.filter((i) => i.verdict?.status === "proposed");

  const batchConfirm = useMutation({
    mutationFn: (keys: string[]) => runBatchConfirm(keys),
    onSuccess: () => {
      setSelected(new Set());
      invalidate();
    },
  });

  const toggle = (signalId: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(signalId) ? next.delete(signalId) : next.add(signalId);
      return next;
    });

  const confirmAll = () => batchConfirm.mutate(confirmable.map((i) => i.signalId));
  const confirmSelected = () => batchConfirm.mutate([...selected]);

  return (
    <section>
      <header style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <h1>Digest</h1>
        <button onClick={() => ingest.mutate()} disabled={ingestRunning || ingest.isPending}>
          {ingestRunning ? "Running ingest…" : "Run ingest"}
        </button>
        <button onClick={() => pass.mutate()} disabled={passRunning || pass.isPending}>
          {passRunning ? "Running pass…" : "Run pass"}
        </button>
        <span style={{ marginLeft: "auto", fontSize: 13, color: "#666" }}>
          {lastPass
            ? `last pass: ${new Date(lastPass.finishedAt ?? lastPass.startedAt).toLocaleString()} · ${lastPass.counts.changes} changes`
            : "no pass yet"}
        </span>
      </header>

      {ingest.isError && <p role="alert">Could not start ingest: {String(ingest.error)}</p>}
      {pass.isError && <p role="alert">Could not start pass: {String(pass.error)}</p>}
      {ingestError && <p role="alert">Ingest job failed: {ingestError}</p>}
      {passError && <p role="alert">Pass job failed: {passError}</p>}
      {passRunning && <p>Pass running in the background…</p>}
      {ingestRunning && <p>Ingest running in the background…</p>}

      {confirmable.length > 0 && (
        <div style={{ display: "flex", gap: 8, margin: "8px 0", alignItems: "center" }}>
          <button
            onClick={confirmSelected}
            disabled={selected.size === 0 || batchConfirm.isPending}
          >
            Confirm selected ({selected.size})
          </button>
          <button onClick={confirmAll} disabled={batchConfirm.isPending}>
            Confirm all proposed ({confirmable.length})
          </button>
          {batchConfirm.isError && (
            <span role="alert">Batch confirm failed: {String(batchConfirm.error)}</span>
          )}
        </div>
      )}

      {digest.isLoading && <p>Loading…</p>}
      {digest.isError && <p role="alert">Could not load digest.</p>}

      {worklist && <DigestWorklist digest={worklist} />}

      <CaptureForm />
      <CapturedTaskList />

      {!digest.isLoading && triageItems.length === 0 && (
        <p>No Triage Items yet. Run ingest to pull the error stream from Linear.</p>
      )}

      <h2 style={{ fontSize: 15, marginTop: 16 }}>All Triage Items</h2>
      {triageItems.map((item) => (
        <TriageItemCard
          key={item.signalId}
          item={item}
          selected={selected.has(item.signalId)}
          onToggleSelect={() => toggle(item.signalId)}
        />
      ))}
    </section>
  );
}
