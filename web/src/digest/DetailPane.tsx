import { useEffect, useState } from "react";
import "./DetailPane.css";
import { ChatPanel } from "../chat/ChatPanel";
import { Actions } from "./Actions";
import { EnrichmentDetail } from "./EnrichmentDetail";
import { VerdictPanel } from "./VerdictPanel";
import { priorityLabel } from "./api";
import type { TriageItem } from "./types";

export type DetailPaneProps = {
  item: TriageItem | null;
  onConfirm?: (signalId: string) => void;
};

export function DetailPane({ item, onConfirm }: DetailPaneProps) {
  if (item === null) {
    return (
      <div className="detail-pane detail-pane--empty">
        <p className="empty">Select a Signal to triage</p>
      </div>
    );
  }

  const issueCount = item.issues.length;

  return (
    <div className="detail-pane" tabIndex={-1}>
      <header className="detail-pane__header">
        <span className="detail-pane__key">{item.strongKey}</span>
        <span className="detail-pane__count">
          {issueCount} Linear {issueCount === 1 ? "issue" : "issues"}
        </span>
        {item.isTriageDebt && (
          <span
            className="chip chip--debt"
            title="No strong match — surfaced as triage debt, not hidden"
          >
            triage debt
          </span>
        )}
      </header>

      <section className="detail-pane__section">
        <div className="detail-pane__table-wrap">
          <table className="data-table detail-pane__issues">
            <thead>
              <tr>
                <th>Identifier</th>
                <th>Title</th>
                <th className="num">Priority</th>
                <th>Status</th>
                <th>Sentry</th>
              </tr>
            </thead>
            <tbody>
              {item.issues.map((issue) => (
                <tr key={issue.id}>
                  <td className="detail-pane__id">{issue.identifier ?? issue.id}</td>
                  <td>{issue.title ?? "—"}</td>
                  <td className="num">{priorityLabel(issue.priority)}</td>
                  <td>{issue.status ?? "—"}</td>
                  <td>
                    {issue.sentryLink
                      ? (
                        <a href={issue.sentryLink} target="_blank" rel="noreferrer">
                          linked
                        </a>
                      )
                      : <span className="detail-pane__muted">none</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {item.enrichment && (
        <section className="detail-pane__section">
          <EnrichmentDetail enrichment={item.enrichment} />
        </section>
      )}

      {item.verdict && (
        <section className="detail-pane__section">
          <VerdictPanel verdict={item.verdict} />
        </section>
      )}

      <section className="detail-pane__section">
        <Actions item={item} onConfirm={onConfirm} />
      </section>

      {item.writeBack.length > 0 && (
        <div className="detail-pane__writeback">
          <span className="detail-pane__writeback-glyph" aria-hidden="true">✓</span>
          <span>
            Written back to Linear ({item.writeBack.length}{" "}
            {item.writeBack.length === 1 ? "issue" : "issues"}) ·{" "}
            {new Date(item.writeBack[0].writtenBackAt).toLocaleString()}
          </span>
        </div>
      )}

      <ChatSection item={item} />
    </div>
  );
}

function ChatSection({ item }: { item: TriageItem }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [item.signalId]);

  return (
    <section className="detail-pane__section detail-pane__chat">
      <button
        type="button"
        className="btn btn--ghost detail-pane__chat-toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className="detail-pane__chat-caret"
          data-open={open}
          aria-hidden="true"
        >
          ›
        </span>
        Deep-dive chat
      </button>
      {open && <ChatPanel signalKey={item.signalId} strongKey={item.strongKey} />}
    </section>
  );
}
