import type {
  CaptureResult,
  CaptureScope,
  CapturedTask,
  CapturedTasksResponse,
  DigestResponse,
  EnrichmentSummary,
  TriggerResult,
  VerdictState,
} from "./types";

export const fetchDigest = async (): Promise<DigestResponse> => {
  const res = await fetch("/api/digest");
  if (!res.ok) throw new Error(`digest failed: ${res.status}`);
  return res.json();
};

// S13: ingest/pass are non-blocking — the POST returns 202 immediately and the
// work runs server-side. The button's "running…" state is driven by the polled
// job status (see DigestRoute), not by this mutation's promise.
export const runIngest = async (): Promise<TriggerResult> => {
  const res = await fetch("/api/ingest", { method: "POST" });
  if (!res.ok) throw new Error(`ingest failed: ${res.status}`);
  return res.json();
};

export const runPass = async (): Promise<TriggerResult> => {
  const res = await fetch("/api/pass", { method: "POST" });
  if (!res.ok) throw new Error(`pass failed: ${res.status}`);
  return res.json();
};

export const runEnrich = async (signalKey: string): Promise<EnrichmentSummary> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/enrich`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`enrich failed: ${res.status}`);
  return res.json();
};

export const runPropose = async (signalKey: string): Promise<VerdictState> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/propose`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`propose failed: ${res.status}`);
  return res.json();
};

export const runConfirm = async (
  signalKey: string,
): Promise<VerdictState & { writeBack: unknown }> => {
  const res = await fetch(
    `/api/triage-items/${encodeURIComponent(signalKey)}/confirm`,
    { method: "POST" },
  );
  if (!res.ok) throw new Error(`confirm failed: ${res.status}`);
  return res.json();
};

export const OVERRIDE_VERDICTS = [
  "actionable",
  "false-positive",
  "stale",
  "monitor",
  "wontfix",
  "needs-info",
] as const;

export const overrideVerdict = async (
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

export const setOwner = async (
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

export const fetchCapturedTasks = async (): Promise<CapturedTasksResponse> => {
  const res = await fetch("/api/captured-tasks");
  if (!res.ok) throw new Error(`captured tasks failed: ${res.status}`);
  return res.json();
};

export const runCapture = async (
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

export const closeCapturedTask = async (id: string): Promise<CapturedTask> => {
  const res = await fetch(`/api/captured-tasks/${encodeURIComponent(id)}/close`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`close failed: ${res.status}`);
  return res.json();
};

export const runBatchConfirm = async (signalKeys: string[]): Promise<unknown> => {
  const res = await fetch("/api/triage-items/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signalKeys }),
  });
  if (!res.ok) throw new Error(`batch confirm failed: ${res.status}`);
  return res.json();
};

export const priorityLabel = (p: number | null): string =>
  p === null || p === 0 ? "—" : `P${p}`;

export const metric = (n: number | null): string => (n === null ? "—" : String(n));

// Turn a raw thrown fetch error ("enrich failed: 500") into a short,
// plain-language message with a recovery hint. Call sites prefix the action.
export const humanizeError = (e: unknown): string => {
  const raw = e instanceof Error ? e.message : String(e);
  const status = raw.match(/(\d{3})\s*$/)?.[1];
  switch (status) {
    case "500":
    case "502":
    case "503":
      return "the server hit an error — try again";
    case "404":
      return "not found — it may have changed; refresh and retry";
    case "401":
    case "403":
      return "not authorized — check credentials";
    case "409":
      return "already changed by another action — refresh and retry";
    default:
      if (status) return `request failed (${status}) — try again`;
      return raw.replace(/^Error:\s*/, "") || "something went wrong — try again";
  }
};
