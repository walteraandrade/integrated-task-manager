import "./VerdictPanel.css";
import type { VerdictState } from "./types";

export type VerdictPanelProps = {
  verdict: VerdictState;
};

const VERDICT_CHIP: Record<string, string> = {
  actionable: "chip--actionable",
  "false-positive": "chip--false-positive",
  stale: "chip--stale",
  monitor: "chip--monitor",
  wontfix: "chip--wontfix",
  "needs-info": "chip--needs-info",
};

const formatTimestamp = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function VerdictPanel({ verdict }: VerdictPanelProps) {
  const confirmed = verdict.status === "confirmed";
  const chipClass = VERDICT_CHIP[verdict.verdict] ?? "";
  const stamp = confirmed
    ? formatTimestamp(verdict.confirmedAt ?? verdict.proposedAt)
    : formatTimestamp(verdict.proposedAt);

  return (
    <section
      className={`panel verdict-panel verdict-panel--${
        confirmed ? "confirmed" : "proposed"
      }`}
      aria-label={`${confirmed ? "Confirmed" : "Proposed"} verdict`}
    >
      <header className="verdict-panel__head">
        <span className="verdict-panel__status" aria-hidden="true">
          <span className="verdict-panel__glyph">{confirmed ? "✓" : "○"}</span>
          {confirmed ? "Confirmed" : "Proposed"}
        </span>
        <span className={`chip ${chipClass} verdict-panel__verdict`}>
          {verdict.verdict}
        </span>
        {stamp && (
          <time className="verdict-panel__time">
            {confirmed ? "confirmed " : "proposed "}
            {stamp}
          </time>
        )}
      </header>

      {verdict.rationale && (
        <p className="verdict-panel__rationale">{verdict.rationale}</p>
      )}
    </section>
  );
}
