import "./EnrichmentDetail.css";
import type { EnrichmentSummary } from "./types";
import { metric } from "./api";

export type EnrichmentDetailProps = {
  enrichment: EnrichmentSummary;
};

export function EnrichmentDetail({ enrichment }: EnrichmentDetailProps) {
  if (enrichment.skipped) {
    return (
      <div className="enrichment-detail enrichment-detail--skipped">
        <span className="enrichment-detail__skip-label">Not enriched</span>
        <span className="enrichment-detail__skip-reason">
          {enrichment.reason ?? "no reason given"}
        </span>
      </div>
    );
  }

  const s = enrichment.sentry;
  const ph = enrichment.posthog;

  return (
    <div className="enrichment-detail">
      {s && (
        <div className="enrichment-detail__row">
          <span className="enrichment-detail__label">Sentry</span>
          <span className="enrichment-detail__value">
            <span className="enrichment-detail__title">{s.title}</span>
            <span className="enrichment-detail__metrics">
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">users</span>
                <span className="enrichment-detail__metric-val">{metric(s.userCount)}</span>
              </span>
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">events</span>
                <span className="enrichment-detail__metric-val">{metric(s.events)}</span>
              </span>
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">last seen</span>
                <span className="enrichment-detail__metric-val">{s.lastSeen ?? "—"}</span>
              </span>
            </span>
            {s.culprit && (
              <span className="enrichment-detail__culprit">{s.culprit}</span>
            )}
          </span>
        </div>
      )}

      {ph && (
        <div className="enrichment-detail__row">
          <span className="enrichment-detail__label">PostHog impact</span>
          <span className="enrichment-detail__value">
            <span className="enrichment-detail__metrics">
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">occurrences</span>
                <span className="enrichment-detail__metric-val">{metric(ph.occurrences)}</span>
              </span>
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">users</span>
                <span className="enrichment-detail__metric-val">{metric(ph.users)}</span>
              </span>
              <span className="enrichment-detail__metric">
                <span className="enrichment-detail__metric-key">sessions</span>
                <span className="enrichment-detail__metric-val">{metric(ph.sessions)}</span>
              </span>
            </span>
          </span>
        </div>
      )}

      {enrichment.rootCause && (
        <div className="enrichment-detail__row">
          <span className="enrichment-detail__label">
            Root cause
            {enrichment.rootCauseBy && (
              <span className="enrichment-detail__by">{enrichment.rootCauseBy}</span>
            )}
          </span>
          <span className="enrichment-detail__value enrichment-detail__root-cause">
            {enrichment.rootCause}
          </span>
        </div>
      )}

      {enrichment.stacktraceExcerpt && (
        <details className="enrichment-detail__stacktrace">
          <summary className="enrichment-detail__summary">Stacktrace excerpt</summary>
          <pre className="enrichment-detail__pre">{enrichment.stacktraceExcerpt}</pre>
        </details>
      )}
    </div>
  );
}
