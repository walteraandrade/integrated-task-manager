import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CaptureScope } from "./types";
import { closeCapturedTask, fetchCapturedTasks, runCapture } from "./api";
import "./TasksView.css";

export type TasksViewProps = Record<string, never>;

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

  const disabled = capture.isPending || text.trim().length === 0;

  return (
    <section className="panel tasks-view__capture" aria-labelledby="tasks-capture-heading">
      <h2 id="tasks-capture-heading" className="tasks-view__heading">Capture a request</h2>
      <p className="tasks-view__note">
        Manual capture only — Claude drafts the Linear Issue(s). No Signal, no Verdict.
      </p>
      <textarea
        className="tasks-view__textarea"
        value={text}
        placeholder="e.g. rotate the prod DB password"
        onChange={(e) => setText(e.target.value)}
        rows={3}
      />
      <div className="tasks-view__capture-controls">
        <label className="tasks-view__radio">
          <input
            type="radio"
            name="scope"
            checked={scope === "trivial"}
            onChange={() => setScope("trivial")}
          />
          Trivial (create + close at once)
        </label>
        <label className="tasks-view__radio">
          <input
            type="radio"
            name="scope"
            checked={scope === "larger"}
            onChange={() => setScope("larger")}
          />
          Larger (graduate into several issues)
        </label>
        <button
          type="button"
          className="btn btn--primary tasks-view__capture-submit"
          onClick={() => capture.mutate()}
          disabled={disabled}
        >
          {capture.isPending ? "Capturing…" : "Capture"}
        </button>
      </div>
      {capture.isError && (
        <p className="tasks-view__error" role="alert">
          Capture failed: {String(capture.error)}
        </p>
      )}
      {capture.isSuccess && (
        <div className="tasks-view__result">
          <strong>Drafted by {capture.data.draftedBy}</strong> — created{" "}
          {capture.data.tasks.length}{" "}
          {capture.data.tasks.length === 1 ? "issue" : "issues"}
          {capture.data.scope === "trivial" ? " (closed)" : ""}:
          <ul className="tasks-view__result-list">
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

  if (tasks.isLoading) {
    return <p className="empty tasks-view__list-status">Loading captured tasks…</p>;
  }
  if (tasks.isError) {
    return (
      <p className="tasks-view__error" role="alert">
        Could not load captured tasks.
      </p>
    );
  }
  if (list.length === 0) {
    return <p className="empty tasks-view__list-status">No captured tasks yet.</p>;
  }

  return (
    <section className="tasks-view__list" aria-labelledby="tasks-list-heading">
      <h2 id="tasks-list-heading" className="tasks-view__heading">
        Captured Tasks ({list.length})
      </h2>
      {close.isError && (
        <p className="tasks-view__error" role="alert">
          Close failed: {String(close.error)}
        </p>
      )}
      <div className="tasks-view__table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Issue</th>
              <th>Title</th>
              <th>Status</th>
              <th>Registered</th>
              <th aria-label="Actions"></th>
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
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => close.mutate(t.id)}
                      disabled={close.isPending}
                    >
                      {close.isPending ? "Closing…" : "Close"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TasksView(_props: TasksViewProps) {
  return (
    <div className="tasks-view">
      <CaptureForm />
      <CapturedTaskList />
    </div>
  );
}
