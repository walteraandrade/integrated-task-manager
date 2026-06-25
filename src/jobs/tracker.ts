// In-memory single-flight job tracker (S13). A long agent-backed trigger
// (ingest / Pass) runs in the background; this records its state so the UI can
// poll instead of blocking on the request. A second trigger while one is
// running returns the current status and does NOT start a duplicate run — the
// background work owns the watermark, so a failure/timeout is recorded here and
// the watermark is left stale (retried next launch), never crashing the server.

export type JobState = "idle" | "running" | "error";

export type JobStatus = {
  readonly state: JobState;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly lastError: string | null;
};

export type JobTrigger = {
  readonly started: boolean;
  readonly status: JobStatus;
};

const idle: JobStatus = { state: "idle", startedAt: null, finishedAt: null, lastError: null };

export type Job = {
  readonly status: () => JobStatus;
  // Start `work` in the background iff not already running. Returns `started`
  // false + the current status when a run is in flight (single-flight). Errors
  // from `work` are caught and recorded — never rethrown — so a background
  // failure cannot crash the server.
  readonly trigger: (work: () => Promise<unknown>) => JobTrigger;
};

export const createJob = (): Job => {
  let status: JobStatus = idle;

  const status_ = () => status;

  const trigger = (work: () => Promise<unknown>): JobTrigger => {
    if (status.state === "running") return { started: false, status };
    status = {
      state: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      lastError: null,
    };
    (async () => {
      try {
        await work();
        status = {
          ...status,
          state: "idle",
          finishedAt: new Date().toISOString(),
          lastError: null,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        status = {
          ...status,
          state: "error",
          finishedAt: new Date().toISOString(),
          lastError: message,
        };
      }
    })();
    return { started: true, status };
  };

  return { status: status_, trigger };
};

export type Jobs = {
  readonly ingest: Job;
  readonly pass: Job;
};

export const createJobs = (): Jobs => ({ ingest: createJob(), pass: createJob() });
