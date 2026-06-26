import "./Toolbar.css";
import type { Jobs, PassRecord } from "./types";

export type ToolbarProps = {
  lastPass: PassRecord | null;
  jobs: Jobs | null;
  decisionCount: number;
  ingestRunning: boolean;
  passRunning: boolean;
  onIngest: () => void;
  onPass: () => void;
  selectedCount: number;
  confirmableCount: number;
  onConfirmSelected: () => void;
  onConfirmAll: () => void;
  batchPending: boolean;
  triageActive: boolean;
};

function formatPass(lastPass: PassRecord): string {
  const when = new Date(lastPass.finishedAt ?? lastPass.startedAt);
  return when.toLocaleString();
}

export function Toolbar(props: ToolbarProps) {
  const {
    lastPass,
    jobs,
    decisionCount,
    ingestRunning,
    passRunning,
    onIngest,
    onPass,
    selectedCount,
    confirmableCount,
    onConfirmSelected,
    onConfirmAll,
    batchPending,
    triageActive,
  } = props;

  const ingestError = jobs?.ingest.lastError ?? null;
  const passError = jobs?.pass.lastError ?? null;
  const hasBatch = triageActive && confirmableCount > 0;

  return (
    <header className="toolbar">
      <div className="toolbar__row">
        <h1 className="toolbar__title">Triage Console</h1>

        <div className="toolbar__group toolbar__group--actions">
          <button
            type="button"
            className="btn"
            onClick={onIngest}
            disabled={ingestRunning}
            aria-busy={ingestRunning}
          >
            {ingestRunning && <span className="toolbar__spinner" aria-hidden="true" />}
            {ingestRunning ? "Running ingest…" : "Run ingest"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onPass}
            disabled={passRunning}
            aria-busy={passRunning}
          >
            {passRunning && <span className="toolbar__spinner" aria-hidden="true" />}
            {passRunning ? "Running pass…" : "Run pass"}
          </button>
        </div>

        <div className="toolbar__status" aria-live="polite">
          {lastPass ? (
            <>
              <span className="toolbar__status-label">last pass</span>
              <time
                className="toolbar__status-value"
                dateTime={lastPass.finishedAt ?? lastPass.startedAt}
              >
                {formatPass(lastPass)}
              </time>
              <span className="toolbar__status-sep" aria-hidden="true">
                ·
              </span>
              <span className="toolbar__status-value">
                {lastPass.counts.changes} change{lastPass.counts.changes === 1 ? "" : "s"}
              </span>
            </>
          ) : (
            <span className="toolbar__status-label">no pass yet</span>
          )}
        </div>

        <div className="toolbar__spacer" />

        {triageActive && (
          <div
            className={
              "toolbar__decide" +
              (decisionCount > 0 ? " toolbar__decide--active" : "")
            }
            aria-live="polite"
          >
            <span className="toolbar__decide-count">{decisionCount}</span>
            <span className="toolbar__decide-label">to decide</span>
          </div>
        )}

        {hasBatch && (
          <div className="toolbar__group toolbar__group--batch">
            <button
              type="button"
              className="btn"
              onClick={onConfirmSelected}
              disabled={selectedCount === 0 || batchPending}
              aria-busy={batchPending}
            >
              Confirm selected ({selectedCount})
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={onConfirmAll}
              disabled={batchPending}
              aria-busy={batchPending}
            >
              {batchPending && <span className="toolbar__spinner" aria-hidden="true" />}
              Confirm all proposed ({confirmableCount})
            </button>
          </div>
        )}
      </div>

      {(ingestError || passError || ingestRunning || passRunning) && (
        <div className="toolbar__row toolbar__row--secondary">
          {ingestRunning && (
            <span className="toolbar__note">Ingest running in the background…</span>
          )}
          {passRunning && (
            <span className="toolbar__note">Pass running in the background…</span>
          )}
          {ingestError && (
            <span className="toolbar__note toolbar__note--error" role="alert">
              Ingest job failed: {ingestError}
            </span>
          )}
          {passError && (
            <span className="toolbar__note toolbar__note--error" role="alert">
              Pass job failed: {passError}
            </span>
          )}
        </div>
      )}
    </header>
  );
}
