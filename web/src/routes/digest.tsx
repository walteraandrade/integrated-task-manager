import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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

type TriageItem = {
  signalId: string;
  strongKey: string;
  isTriageDebt: boolean;
  state: string | null;
  issues: OverlayIssue[];
  enrichment: EnrichmentSummary | null;
};

type DigestResponse = { triageItems: TriageItem[] };

type IngestSummary = {
  fetched: number;
  ingested: number;
  updated: number;
  withSentryLink: number;
  signals: number;
  triageDebt: number;
};

const fetchDigest = async (): Promise<DigestResponse> => {
  const res = await fetch("/api/digest");
  if (!res.ok) throw new Error(`digest failed: ${res.status}`);
  return res.json();
};

const runIngest = async (): Promise<IngestSummary> => {
  const res = await fetch("/api/ingest", { method: "POST" });
  if (!res.ok) throw new Error(`ingest failed: ${res.status}`);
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

function TriageItemCard({ item }: { item: TriageItem }) {
  const queryClient = useQueryClient();
  const enrich = useMutation({
    mutationFn: () => runEnrich(item.signalId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["digest"] }),
  });

  return (
    <article style={{ border: "1px solid #ccc", borderRadius: 6, padding: 12, marginBottom: 12 }}>
      <header style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <strong>Signal {item.strongKey}</strong>
        <span>· {item.issues.length} Linear {item.issues.length === 1 ? "issue" : "issues"}</span>
        {item.isTriageDebt && (
          <mark title="No strong match — surfaced as triage debt, not hidden">triage debt</mark>
        )}
        <button
          style={{ marginLeft: "auto" }}
          onClick={() => enrich.mutate()}
          disabled={enrich.isPending}
        >
          {enrich.isPending ? "Enriching…" : "Enrich"}
        </button>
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
      {item.enrichment && <EnrichmentDetail enrichment={item.enrichment} />}
    </article>
  );
}

export function DigestRoute() {
  const queryClient = useQueryClient();
  const digest = useQuery({ queryKey: ["digest"], queryFn: fetchDigest });

  const ingest = useMutation({
    mutationFn: runIngest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["digest"] }),
  });

  const triageItems = digest.data?.triageItems ?? [];

  return (
    <section>
      <header>
        <h1>Digest</h1>
        <button onClick={() => ingest.mutate()} disabled={ingest.isPending}>
          {ingest.isPending ? "Running ingest…" : "Run ingest"}
        </button>
      </header>

      {ingest.isError && <p role="alert">Ingest failed: {String(ingest.error)}</p>}
      {ingest.isSuccess && (
        <p>
          Ingested {ingest.data.ingested} new, updated {ingest.data.updated} (
          {ingest.data.withSentryLink} with a Sentry link). Resolved into {ingest.data.signals}{" "}
          Signals ({ingest.data.triageDebt} triage debt).
        </p>
      )}

      {digest.isLoading && <p>Loading…</p>}
      {digest.isError && <p role="alert">Could not load digest.</p>}

      {!digest.isLoading && triageItems.length === 0 && (
        <p>No Triage Items yet. Run ingest to pull the error stream from Linear.</p>
      )}

      {triageItems.map((item) => <TriageItemCard key={item.signalId} item={item} />)}
    </section>
  );
}
