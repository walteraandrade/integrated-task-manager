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

type TriageItem = {
  signalId: string;
  strongKey: string;
  isTriageDebt: boolean;
  state: string | null;
  issues: OverlayIssue[];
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

const priorityLabel = (p: number | null): string =>
  p === null || p === 0 ? "—" : `P${p}`;

function TriageItemCard({ item }: { item: TriageItem }) {
  return (
    <article style={{ border: "1px solid #ccc", borderRadius: 6, padding: 12, marginBottom: 12 }}>
      <header style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
        <strong>Signal {item.strongKey}</strong>
        <span>· {item.issues.length} Linear {item.issues.length === 1 ? "issue" : "issues"}</span>
        {item.isTriageDebt && (
          <mark title="No strong match — surfaced as triage debt, not hidden">triage debt</mark>
        )}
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
