import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import "./digest.css";
import { Toolbar } from "../digest/Toolbar";
import { QueuePane } from "../digest/QueuePane";
import { DetailPane } from "../digest/DetailPane";
import { TasksView } from "../digest/TasksView";
import type { Digest, TriageItem } from "../digest/types";
import {
  fetchDigest,
  humanizeError,
  runBatchConfirm,
  runEnrich,
  runIngest,
  runPass,
  runPropose,
} from "../digest/api";

// Confirm writes back to Linear and is irreversible. Rather than block the
// keyboard-first flow with a dialog, every confirm path is staged through a
// short undo window: the write-back fires only after it elapses (or "Confirm
// now"); "Undo" cancels it. An accidental `c` is recoverable.
const CONFIRM_UNDO_MS = 5000;

// The QueuePane renders blocks top-to-bottom, entries in order. Keyboard nav
// (j/k) must follow that exact visual order, so flatten the same way and dedupe
// by signalId — a Signal can appear in more than one block (e.g. needs-decision
// + going-stale); selection is per-Signal, so the first occurrence wins.
function flattenQueue(digest: Digest | null): string[] {
  if (!digest) return [];
  const seen = new Set<string>();
  const order: string[] = [];
  for (const block of digest.blocks) {
    for (const entry of block.entries) {
      if (!seen.has(entry.signalId)) {
        seen.add(entry.signalId);
        order.push(entry.signalId);
      }
    }
  }
  return order;
}

const isTypingTarget = (el: EventTarget | null): boolean => {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
};

export function DigestRoute() {
  const queryClient = useQueryClient();
  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["digest"] }),
    [queryClient],
  );

  const [view, setView] = useState<"triage" | "tasks">("triage");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // S13: poll while either background job is running so the UI tracks the job
  // status (not the trigger's promise). On completion the next poll returns the
  // fresh results and the running flag clears — no permanently-stuck button.
  const digest = useQuery({
    queryKey: ["digest"],
    queryFn: fetchDigest,
    refetchInterval: (query) => {
      const j = query.state.data?.jobs;
      return j && (j.ingest.state === "running" || j.pass.state === "running") ? 1500 : false;
    },
  });

  const ingestRunning = digest.data?.jobs.ingest.state === "running";
  const passRunning = digest.data?.jobs.pass.state === "running";

  // Fire-and-forget triggers: the 202 returns at once and polling takes over.
  const ingest = useMutation({ mutationFn: runIngest, onSuccess: invalidate });
  const pass = useMutation({ mutationFn: runPass, onSuccess: invalidate });

  const triageItems = useMemo(() => digest.data?.triageItems ?? [], [digest.data]);
  const worklist = digest.data?.digest ?? null;
  const lastPass = digest.data?.lastPass ?? null;
  const jobs = digest.data?.jobs ?? null;
  const confirmable = useMemo(
    () => triageItems.filter((i) => i.verdict?.status === "proposed"),
    [triageItems],
  );

  const itemByKey = useMemo(
    () => new Map(triageItems.map((i) => [i.signalId, i])),
    [triageItems],
  );
  const queueOrder = useMemo(() => flattenQueue(worklist), [worklist]);

  const selectedItem: TriageItem | null = selectedKey != null
    ? itemByKey.get(selectedKey) ?? null
    : null;

  const batchConfirm = useMutation({
    mutationFn: (keys: string[]) => runBatchConfirm(keys),
    onSuccess: () => {
      setSelected(new Set());
      invalidate();
    },
  });

  // Single-key detail actions reuse the same endpoints as the Actions panel.
  const enrich = useMutation({ mutationFn: (k: string) => runEnrich(k), onSuccess: invalidate });
  const propose = useMutation({ mutationFn: (k: string) => runPropose(k), onSuccess: invalidate });

  // ---- Confirm undo-window (the single guard for the irreversible write-back) ----
  const [pendingConfirm, setPendingConfirm] = useState<string[]>([]);
  const pendingRef = useRef<{ keys: string[]; timer: number } | null>(null);

  const scheduleConfirm = useCallback((keys: string[]) => {
    const valid = keys.filter((k) => itemByKey.get(k)?.verdict?.status === "proposed");
    if (valid.length === 0) return;
    const existing = pendingRef.current;
    if (existing) clearTimeout(existing.timer);
    const merged = new Set(existing?.keys ?? []);
    valid.forEach((k) => merged.add(k));
    const keysArr = [...merged];
    const timer = window.setTimeout(() => {
      pendingRef.current = null;
      setPendingConfirm([]);
      batchConfirm.mutate(keysArr);
    }, CONFIRM_UNDO_MS);
    pendingRef.current = { keys: keysArr, timer };
    setPendingConfirm(keysArr);
  }, [itemByKey, batchConfirm]);

  const commitConfirm = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingRef.current = null;
    setPendingConfirm([]);
    if (p.keys.length > 0) batchConfirm.mutate(p.keys);
  }, [batchConfirm]);

  const cancelConfirm = useCallback(() => {
    const p = pendingRef.current;
    if (p) clearTimeout(p.timer);
    pendingRef.current = null;
    setPendingConfirm([]);
  }, []);

  // On unmount, drop any pending confirm (safer than firing a write-back after
  // the user has navigated away).
  useEffect(() => () => {
    if (pendingRef.current) clearTimeout(pendingRef.current.timer);
  }, []);

  const toggleBatch = useCallback((signalId: string) => {
    const item = itemByKey.get(signalId);
    if (item?.verdict?.status !== "proposed") return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(signalId)) next.delete(signalId);
      else next.add(signalId);
      return next;
    });
  }, [itemByKey]);

  const confirmAll = () => scheduleConfirm(confirmable.map((i) => i.signalId));
  const confirmSelected = () => scheduleConfirm([...selected]);

  // Drop selection / batch refs that no longer exist after a refresh.
  useEffect(() => {
    if (selectedKey != null && !itemByKey.has(selectedKey)) setSelectedKey(null);
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => itemByKey.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [itemByKey, selectedKey]);

  const move = useCallback((delta: number) => {
    if (queueOrder.length === 0) return;
    const idx = selectedKey != null ? queueOrder.indexOf(selectedKey) : -1;
    const nextIdx = idx < 0
      ? (delta > 0 ? 0 : queueOrder.length - 1)
      : Math.min(queueOrder.length - 1, Math.max(0, idx + delta));
    setSelectedKey(queueOrder[nextIdx]);
  }, [queueOrder, selectedKey]);

  // KEYBOARD-FIRST nav. Ignored while typing in a field. Action keys fire only
  // when a Signal is focused and the action is currently valid (mirrors the
  // Actions panel guards). o/ / are dispatched to the DetailPane via DOM.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (view !== "triage") return;

      switch (e.key) {
        case "j":
        case "ArrowDown":
          e.preventDefault();
          move(1);
          return;
        case "k":
        case "ArrowUp":
          e.preventDefault();
          move(-1);
          return;
      }

      if (selectedKey == null) return;
      const item = itemByKey.get(selectedKey);
      if (!item) return;

      switch (e.key) {
        case "e":
          e.preventDefault();
          enrich.mutate(selectedKey);
          break;
        case "p":
          if (item.enrichment != null) {
            e.preventDefault();
            propose.mutate(selectedKey);
          }
          break;
        case "c":
          if (item.verdict?.status === "proposed") {
            e.preventDefault();
            scheduleConfirm([selectedKey]);
          }
          break;
        case "x":
          e.preventDefault();
          toggleBatch(selectedKey);
          break;
        case "o":
          e.preventDefault();
          (document.getElementById("actions-override-select") as HTMLElement | null)?.focus();
          break;
        case "/":
          e.preventDefault();
          (document.querySelector(".detail-pane__chat-toggle") as HTMLElement | null)?.click();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, move, selectedKey, itemByKey, enrich, propose, scheduleConfirm, toggleBatch]);

  const showEmptyQueue = !digest.isLoading && !digest.isError && triageItems.length === 0;

  return (
    <div className="digest">
      <Toolbar
        lastPass={lastPass}
        jobs={jobs}
        decisionCount={worklist?.decisionCount ?? 0}
        ingestRunning={!!ingestRunning}
        passRunning={!!passRunning}
        onIngest={() => ingest.mutate()}
        onPass={() => pass.mutate()}
        selectedCount={selected.size}
        confirmableCount={confirmable.length}
        onConfirmSelected={confirmSelected}
        onConfirmAll={confirmAll}
        batchPending={batchConfirm.isPending}
        triageActive={view === "triage"}
      />

      <div className="digest__subbar">
        <div className="digest__views" role="tablist" aria-label="View">
          <button
            type="button"
            role="tab"
            aria-selected={view === "triage"}
            className={"btn btn--ghost digest__view-tab" +
              (view === "triage" ? " digest__view-tab--active" : "")}
            onClick={() => setView("triage")}
          >
            Triage Console
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "tasks"}
            className={"btn btn--ghost digest__view-tab" +
              (view === "tasks" ? " digest__view-tab--active" : "")}
            onClick={() => setView("tasks")}
          >
            Tasks
          </button>
        </div>

        {view === "triage" && (
          <div className="digest__hints" aria-hidden="true">
            <span className="digest__hint"><kbd className="kbd">j</kbd><kbd className="kbd">k</kbd> move</span>
            <span className="digest__hint"><kbd className="kbd">e</kbd> enrich</span>
            <span className="digest__hint"><kbd className="kbd">p</kbd> propose</span>
            <span className="digest__hint"><kbd className="kbd">c</kbd> confirm</span>
            <span className="digest__hint"><kbd className="kbd">o</kbd> override</span>
            <span className="digest__hint"><kbd className="kbd">x</kbd> batch</span>
            <span className="digest__hint"><kbd className="kbd">/</kbd> chat</span>
          </div>
        )}

        {(ingest.isError || pass.isError || batchConfirm.isError) && (
          <div className="digest__subbar-errors" role="alert">
            {ingest.isError && (
              <span>
                Couldn't start ingest — {humanizeError(ingest.error)}{" "}
                <button type="button" className="btn btn--ghost" onClick={() => ingest.mutate()}>
                  Retry
                </button>
              </span>
            )}
            {pass.isError && (
              <span>
                Couldn't start pass — {humanizeError(pass.error)}{" "}
                <button type="button" className="btn btn--ghost" onClick={() => pass.mutate()}>
                  Retry
                </button>
              </span>
            )}
            {batchConfirm.isError && (
              <span>
                Confirm failed — {humanizeError(batchConfirm.error)}{" "}
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() =>
                    batchConfirm.variables && batchConfirm.mutate(batchConfirm.variables)}
                >
                  Retry
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      {view === "tasks"
        ? (
          <div className="digest__tasks">
            <TasksView />
          </div>
        )
        : (
          <div className="digest__body" data-pane={selectedKey ? "detail" : "queue"}>
            <aside className="digest__queue">
              {digest.isLoading && <p className="empty">Loading digest…</p>}
              {digest.isError && (
                <p className="empty" role="alert">Could not load digest.</p>
              )}
              {showEmptyQueue && (
                <p className="empty">
                  No Triage Items yet. Run ingest to pull the error stream from Linear.
                </p>
              )}
              {!digest.isLoading && !digest.isError && triageItems.length > 0 && (
                <QueuePane
                  digest={worklist}
                  items={triageItems}
                  selectedKey={selectedKey}
                  onSelect={setSelectedKey}
                  batchSelected={selected}
                  onToggleBatch={toggleBatch}
                />
              )}
            </aside>
            <main className="digest__detail">
              {selectedItem && (
                <button
                  type="button"
                  className="btn btn--ghost digest__back"
                  onClick={() => setSelectedKey(null)}
                >
                  <span aria-hidden="true">‹</span> Queue
                </button>
              )}
              <DetailPane
                item={selectedItem}
                onConfirm={(k) => scheduleConfirm([k])}
              />
            </main>
          </div>
        )}

      {pendingConfirm.length > 0 && (
        <div className="digest__undo" role="status" aria-live="polite">
          <span className="digest__undo-text">
            Confirming {pendingConfirm.length} signal{pendingConfirm.length === 1 ? "" : "s"}
            {" "}→ Linear…
          </span>
          <button type="button" className="btn" onClick={cancelConfirm}>
            Undo
          </button>
          <button type="button" className="btn btn--primary" onClick={commitConfirm}>
            Confirm now
          </button>
          <span className="digest__undo-bar" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
