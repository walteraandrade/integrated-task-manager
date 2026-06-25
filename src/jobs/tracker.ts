// In-memory single-flight job tracker (S13). A long agent-backed trigger
// (ingest / Pass) runs in the background; this records its state so the UI can
// poll instead of blocking on the request. A second trigger while one is
// running returns the current status and does NOT start a duplicate run — the
// background work owns the watermark, so a failure/timeout is recorded here and
// the watermark is left stale (retried next launch), never crashing the server.
//
// S16: a running job now carries optional progress ({enriched/skipped/total})
// and an AbortSignal so a long Pass is observable and cancellable. `work`
// receives a controls object; reporting progress is opt-in (ingest does not).

export type JobState = "idle" | "running" | "error" | "cancelled";

export type JobProgress = {
  readonly enriched: number;
  readonly skipped: number;
  readonly total: number;
};

export type JobStatus = {
  readonly state: JobState;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly lastError: string | null;
  readonly progress: JobProgress | null;
};

export type JobTrigger = {
  readonly started: boolean;
  readonly status: JobStatus;
};

export type JobControls = {
  readonly signal: AbortSignal;
  readonly progress: (progress: JobProgress) => void;
};

const idle: JobStatus = {
  state: "idle",
  startedAt: null,
  finishedAt: null,
  lastError: null,
  progress: null,
};

export type Job = {
  readonly status: () => JobStatus;
  // Start `work` in the background iff not already running. Returns `started`
  // false + the current status when a run is in flight (single-flight). Errors
  // from `work` are caught and recorded — never rethrown — so a background
  // failure cannot crash the server. `work` receives controls to report
  // progress and observe cancellation.
  readonly trigger: (work: (controls: JobControls) => Promise<unknown>) => JobTrigger;
  // Abort an in-flight run (no-op when idle). The work's AbortSignal fires;
  // once it settles the status lands on "cancelled".
  readonly cancel: () => boolean;
};

export const createJob = (): Job => {
  let status: JobStatus = idle;
  let controller: AbortController | null = null;

  const status_ = () => status;

  const cancel = (): boolean => {
    if (status.state !== "running" || !controller) return false;
    controller.abort();
    return true;
  };

  const trigger = (work: (controls: JobControls) => Promise<unknown>): JobTrigger => {
    if (status.state === "running") return { started: false, status };
    controller = new AbortController();
    const ac = controller;
    status = {
      state: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      lastError: null,
      progress: null,
    };
    const report = (progress: JobProgress) => {
      if (status.state === "running") status = { ...status, progress };
    };
    (async () => {
      try {
        await work({ signal: ac.signal, progress: report });
        status = {
          ...status,
          state: ac.signal.aborted ? "cancelled" : "idle",
          finishedAt: new Date().toISOString(),
          lastError: null,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        status = {
          ...status,
          state: ac.signal.aborted ? "cancelled" : "error",
          finishedAt: new Date().toISOString(),
          lastError: ac.signal.aborted ? null : message,
        };
      }
    })();
    return { started: true, status };
  };

  return { status: status_, trigger, cancel };
};

export type Jobs = {
  readonly ingest: Job;
  readonly pass: Job;
};

export const createJobs = (): Jobs => ({ ingest: createJob(), pass: createJob() });
