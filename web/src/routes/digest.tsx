import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

type OverlayIssue = {
  id: string;
  identifier: string | null;
  title: string | null;
  priority: number | null;
  sentryLink: string | null;
  sentryIssueId: string | null;
  status: string | null;
};

type DigestResponse = { issues: OverlayIssue[] };

type IngestSummary = {
  fetched: number;
  ingested: number;
  updated: number;
  withSentryLink: number;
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

export function DigestRoute() {
  const queryClient = useQueryClient();
  const digest = useQuery({ queryKey: ["digest"], queryFn: fetchDigest });

  const ingest = useMutation({
    mutationFn: runIngest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["digest"] }),
  });

  const issues = digest.data?.issues ?? [];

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
          {ingest.data.withSentryLink} with a Sentry link).
        </p>
      )}

      {digest.isLoading && <p>Loading…</p>}
      {digest.isError && <p role="alert">Could not load digest.</p>}

      {!digest.isLoading && issues.length === 0 && (
        <p>No issues yet. Run ingest to pull the error stream from Linear.</p>
      )}

      {issues.length > 0 && (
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
            {issues.map((issue) => (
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
      )}
    </section>
  );
}
