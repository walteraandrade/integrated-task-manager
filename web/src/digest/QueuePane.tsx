import "./QueuePane.css";
import type { CSSProperties } from "react";
import type { DigestEntry, Digest, TriageItem, VerdictState } from "./types";

export type QueuePaneProps = {
  digest: Digest | null;
  items: TriageItem[];
  selectedKey: string | null;
  onSelect: (signalId: string) => void;
  batchSelected: Set<string>;
  onToggleBatch: (signalId: string) => void;
};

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

const VERDICT_CHIP: Record<string, string> = {
  "actionable": "chip--actionable",
  "false-positive": "chip--false-positive",
  "stale": "chip--stale",
  "monitor": "chip--monitor",
  "wontfix": "chip--wontfix",
  "needs-info": "chip--needs-info",
};

function VerdictChip({ verdict }: { verdict: VerdictState }) {
  const mod = VERDICT_CHIP[verdict.verdict] ?? "";
  const label = verdict.status === "confirmed"
    ? verdict.verdict
    : `${verdict.verdict} (proposed)`;
  return <span className={`chip ${mod}`}>{label}</span>;
}

function QueueRow(
  { entry, item, selected, batchSelected, onSelect, onToggleBatch }: {
    entry: DigestEntry;
    item: TriageItem | undefined;
    selected: boolean;
    batchSelected: boolean;
    onSelect: (signalId: string) => void;
    onToggleBatch: (signalId: string) => void;
  },
) {
  const canBatch = item?.verdict?.status === "proposed";
  const rowClass = "queue-pane__row" + (selected ? " queue-pane__row--selected" : "");

  return (
    <li className="queue-pane__item">
      <div className="queue-pane__check">
        <input
          type="checkbox"
          checked={batchSelected}
          disabled={!canBatch}
          onChange={() => onToggleBatch(entry.signalId)}
          onClick={(e) => e.stopPropagation()}
          aria-label={canBatch
            ? `Select ${entry.strongKey} for batch confirm`
            : "No proposed verdict to confirm"}
          title={canBatch ? "Select for batch confirm" : "No proposed verdict to confirm"}
        />
      </div>
      <button
        type="button"
        className={rowClass}
        aria-pressed={selected}
        onClick={() => onSelect(entry.signalId)}
      >
        <span className="queue-pane__line1">
          <span className="queue-pane__key">{entry.strongKey}</span>
          <span
            className="queue-pane__score"
            title={`rank ${entry.score.toFixed(2)} — impact × recency × SLA (0–1)`}
          >
            <span
              className="queue-pane__score-bar"
              style={{ "--score": entry.score } as CSSProperties}
              aria-hidden="true"
            />
            <span className="queue-pane__score-num">{entry.score.toFixed(2)}</span>
          </span>
        </span>
        <span className="queue-pane__line2">
          <span className="queue-pane__chips">
            {entry.isRegression && (
              <span className="chip chip--regression" title="Regression — re-confirm">
                regression
              </span>
            )}
            {item?.isTriageDebt && (
              <span
                className="chip chip--debt"
                title="No strong match — surfaced as triage debt, not hidden"
              >
                triage debt
              </span>
            )}
            {item?.verdict && <VerdictChip verdict={item.verdict} />}
          </span>
          {/* "proposed" reason just restates the needs-decision block — drop it as noise. */}
          {entry.reason !== "proposed" && (
            <span className="queue-pane__reason" title={reasonLabel(entry.reason)}>
              {reasonLabel(entry.reason)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

export function QueuePane(props: QueuePaneProps) {
  const { digest, items, selectedKey, onSelect, batchSelected, onToggleBatch } = props;

  if (!digest) {
    return (
      <div className="queue-pane">
        <p className="empty">No digest yet.</p>
      </div>
    );
  }

  const itemByKey = new Map(items.map((i) => [i.signalId, i]));

  return (
    <div className="queue-pane">
      {digest.blocks.map((block) => (
        <section className="queue-pane__block" key={block.key}>
          <header className="queue-pane__block-header">
            <span className="queue-pane__block-title">{block.title}</span>
            <span className="queue-pane__block-count">{block.entries.length}</span>
            {block.key === "needs-decision" && digest.decisionCount > 0 && (
              <span className="queue-pane__block-decide">{digest.decisionCount} to decide</span>
            )}
          </header>
          {block.entries.length === 0
            ? <p className="empty">Nothing here.</p>
            : (
              <ul className="queue-pane__list">
                {block.entries.map((entry) => (
                  <QueueRow
                    key={`${block.key}:${entry.signalId}:${entry.reason}`}
                    entry={entry}
                    item={itemByKey.get(entry.signalId)}
                    selected={selectedKey === entry.signalId}
                    batchSelected={batchSelected.has(entry.signalId)}
                    onSelect={onSelect}
                    onToggleBatch={onToggleBatch}
                  />
                ))}
              </ul>
            )}
        </section>
      ))}
    </div>
  );
}
