import "./Actions.css";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TriageItem } from "./types";
import {
  humanizeError,
  OVERRIDE_VERDICTS,
  overrideVerdict,
  runConfirm,
  runEnrich,
  runPropose,
  setOwner,
} from "./api";

export type ActionsProps = {
  item: TriageItem;
  // When provided, Confirm routes through the parent's undo-window guard instead
  // of firing the irreversible write-back immediately.
  onConfirm?: (signalId: string) => void;
};

// Lead-only manual override. UNLIKE Owner, this IS a re-triage: it records a
// human-authored PROPOSED verdict and resets any prior confirm to proposed.
// "duplicate" is intentionally NOT offered (structural via the Signal model).
// No write-back here — the lead still Confirms.
function OverrideControl({ item }: { item: TriageItem }) {
  const queryClient = useQueryClient();
  const [verdict, setVerdict] = useState<string>(item.verdict?.verdict ?? "actionable");
  const [rationale, setRationale] = useState("");
  const override = useMutation({
    mutationFn: () => overrideVerdict(item.signalId, verdict, rationale),
    onSuccess: () => {
      setRationale("");
      queryClient.invalidateQueries({ queryKey: ["digest"] });
    },
  });

  return (
    <div className="actions__control">
      <label className="actions__label" htmlFor="actions-override-select">
        Override verdict
      </label>
      <div className="actions__row">
        <select
          id="actions-override-select"
          className="actions__select"
          value={verdict}
          onChange={(e) => setVerdict(e.target.value)}
        >
          {OVERRIDE_VERDICTS.map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
        <input
          className="actions__input actions__input--grow"
          type="text"
          value={rationale}
          placeholder="rationale (optional)"
          onChange={(e) => setRationale(e.target.value)}
        />
        <button
          className="btn"
          type="button"
          onClick={() => override.mutate()}
          disabled={override.isPending}
        >
          {override.isPending ? "Saving…" : "Set verdict"}
        </button>
      </div>
      {override.isError && (
        <p className="actions__error" role="alert">
          Override failed — {humanizeError(override.error)}{" "}
          <button
            className="btn btn--ghost actions__retry"
            type="button"
            onClick={() => override.mutate()}
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}

// Owner is a SEPARATE axis from the Verdict, meaningful only on `actionable`
// items and set ONLY by the lead. Changing it is not a re-triage.
function OwnerControl({ item }: { item: TriageItem }) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["digest"] });
  const [draft, setDraft] = useState(item.owner ?? "");
  const assign = useMutation({
    mutationFn: (owner: string | null) => setOwner(item.signalId, owner),
    onSuccess: invalidate,
  });

  return (
    <div className="actions__control">
      <label className="actions__label" htmlFor="actions-owner-input">
        Owner
      </label>
      <div className="actions__row">
        <span className="actions__owner-current">
          {item.owner ?? "unassigned"}
        </span>
        <input
          id="actions-owner-input"
          className="actions__input actions__input--grow"
          type="text"
          value={draft}
          placeholder="assignee"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          className="btn"
          type="button"
          onClick={() => assign.mutate(draft.trim() ? draft.trim() : null)}
          disabled={assign.isPending}
        >
          {assign.isPending ? "Saving…" : "Set owner"}
        </button>
        {item.owner && (
          <button
            className="btn btn--ghost"
            type="button"
            onClick={() => {
              setDraft("");
              assign.mutate(null);
            }}
            disabled={assign.isPending}
          >
            Clear
          </button>
        )}
      </div>
      {assign.isError && (
        <p className="actions__error" role="alert">
          Owner failed — {humanizeError(assign.error)}{" "}
          <button
            className="btn btn--ghost actions__retry"
            type="button"
            onClick={() => assign.mutate(draft.trim() ? draft.trim() : null)}
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}

export function Actions({ item, onConfirm }: ActionsProps) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["digest"] });
  const enrich = useMutation({
    mutationFn: () => runEnrich(item.signalId),
    onSuccess: invalidate,
  });
  const propose = useMutation({
    mutationFn: () => runPropose(item.signalId),
    onSuccess: invalidate,
  });
  // Fallback path only — used when no onConfirm guard is wired from the parent.
  const confirm = useMutation({
    mutationFn: () => runConfirm(item.signalId),
    onSuccess: invalidate,
  });

  const canConfirm = item.verdict?.status === "proposed";
  const canPropose = item.enrichment != null;

  return (
    <div className="actions">
      <div className="actions__progression">
        <button
          className="btn"
          type="button"
          onClick={() => enrich.mutate()}
          disabled={enrich.isPending}
        >
          {enrich.isPending ? "Enriching…" : "Enrich"}
        </button>
        <button
          className="btn"
          type="button"
          onClick={() => propose.mutate()}
          disabled={propose.isPending || !canPropose}
          title={canPropose ? undefined : "Enrich first"}
        >
          {propose.isPending ? "Proposing…" : "Propose verdict"}
        </button>
        {canConfirm && (
          <button
            className="btn btn--primary"
            type="button"
            onClick={() => onConfirm ? onConfirm(item.signalId) : confirm.mutate()}
            disabled={!onConfirm && confirm.isPending}
            title="Writes the verdict back to Linear"
          >
            {!onConfirm && confirm.isPending ? "Confirming…" : "Confirm"}
          </button>
        )}
      </div>

      {enrich.isError && (
        <p className="actions__error" role="alert">
          Enrich failed — {humanizeError(enrich.error)}{" "}
          <button
            className="btn btn--ghost actions__retry"
            type="button"
            onClick={() => enrich.mutate()}
          >
            Retry
          </button>
        </p>
      )}
      {propose.isError && (
        <p className="actions__error" role="alert">
          Propose failed — {humanizeError(propose.error)}{" "}
          <button
            className="btn btn--ghost actions__retry"
            type="button"
            onClick={() => propose.mutate()}
          >
            Retry
          </button>
        </p>
      )}
      {confirm.isError && (
        <p className="actions__error" role="alert">
          Confirm failed — {humanizeError(confirm.error)}{" "}
          <button
            className="btn btn--ghost actions__retry"
            type="button"
            onClick={() => confirm.mutate()}
          >
            Retry
          </button>
        </p>
      )}

      <OverrideControl item={item} />
      {item.verdict?.verdict === "actionable" && <OwnerControl item={item} />}
    </div>
  );
}
