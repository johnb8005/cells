import React, { useEffect, useState, useSyncExternalStore } from "react";
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  X,
} from "lucide-react";
import type { EditorApi } from "./DocumentEditor";
import { documentStore } from "./documentStore";
import {
  type TrackedChange,
  acceptChange,
  listChanges,
  rejectChange,
} from "./editor/trackChanges";
import "./ReviewBar.css";

/** The changes the selection touches, or the one the caret is in. */
function selectedChanges(root: HTMLElement): TrackedChange[] {
  const sel = document.getSelection();
  if (!sel?.rangeCount || !root.contains(sel.anchorNode)) return [];
  const range = sel.getRangeAt(0);
  return listChanges(root).filter((c) =>
    range.collapsed
      ? c.el.contains(range.startContainer)
      : range.intersectsNode(c.el),
  );
}

function selectChange(el: HTMLElement): void {
  const sel = document.getSelection();
  if (!sel) return;
  const r = document.createRange();
  r.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(r);
  el.scrollIntoView({ block: "center", behavior: "smooth" });
}

const when = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

/**
 * Review > Track changes, like Word's Review tab: turn tracking on or off,
 * step through the changes and accept or reject them.
 */
export function ReviewBar({ editor }: { editor: EditorApi }) {
  const tracking = useSyncExternalStore(
    (listener) => documentStore.subscribe(listener),
    () => !!documentStore.getDocument().trackChanges,
  );
  // Recount on edits and when the caret moves
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const unsub = documentStore.subscribe(bump);
    document.addEventListener("selectionchange", bump);
    return () => {
      unsub();
      document.removeEventListener("selectionchange", bump);
    };
  }, []);

  const root = editor.root();
  const changes = root ? listChanges(root) : [];
  if (!tracking && !changes.length) return null;
  const current = root ? selectedChanges(root) : [];
  const first = current[0];
  const index = first ? changes.findIndex((c) => c.el === first.el) : -1;

  const go = (step: 1 | -1) => {
    if (!changes.length) return;
    const from = index >= 0 ? index : step === 1 ? -1 : changes.length;
    const next = changes[(from + step + changes.length) % changes.length];
    editor.focus();
    selectChange(next.el);
  };

  /** Accept or reject what's selected, then go to the next change. */
  const decide = (fn: (el: Element) => void) => {
    let after: HTMLElement | null = null;
    editor.change((r) => {
      const targets = selectedChanges(r);
      const every = listChanges(r);
      const last = targets[targets.length - 1];
      const at = last ? every.findIndex((c) => c.el === last.el) : -1;
      after = at >= 0 ? (every[at + 1]?.el ?? null) : null;
      targets.forEach((c) => fn(c.el));
    });
    const next = after as HTMLElement | null;
    if (next?.isConnected) selectChange(next);
  };

  const all = (fn: (el: Element) => void) =>
    editor.change((r) => listChanges(r).forEach((c) => fn(c.el)));

  return (
    <div
      className="review-bar"
      role="toolbar"
      aria-label="Track changes"
      // Keep the editor's selection: the buttons act on it
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className={`review-toggle${tracking ? " on" : ""}`}
        aria-pressed={tracking}
        onClick={() => documentStore.setTrackChanges(!tracking)}
        title={
          tracking
            ? "Track changes is on: your edits are marked. Click to stop."
            : "Track changes is off. Click to mark your edits."
        }
      >
        <FilePenLine size={15} />
        Track changes
        <span className="review-switch" aria-hidden="true" />
      </button>
      <span className="review-count">
        {changes.length === 0
          ? "No changes yet"
          : index >= 0
            ? `Change ${index + 1} of ${changes.length}`
            : `${changes.length} change${changes.length === 1 ? "" : "s"}`}
      </span>
      {first && (
        <span className="review-who" title={when(first.date)}>
          {first.kind === "insertion" ? "Inserted" : "Deleted"} by{" "}
          {first.author}
          {first.date && <> · {when(first.date)}</>}
        </span>
      )}
      <span className="review-spacer" />
      <button
        type="button"
        onClick={() => go(-1)}
        disabled={!changes.length}
        title="Previous change"
        aria-label="Previous change"
      >
        <ChevronLeft size={16} />
      </button>
      <button
        type="button"
        onClick={() => go(1)}
        disabled={!changes.length}
        title="Next change"
        aria-label="Next change"
      >
        <ChevronRight size={16} />
      </button>
      <button
        type="button"
        onClick={() => decide(acceptChange)}
        disabled={!current.length}
        title="Accept the selected change and go to the next one"
      >
        <Check size={15} /> Accept
      </button>
      <button
        type="button"
        onClick={() => decide(rejectChange)}
        disabled={!current.length}
        title="Reject the selected change and go to the next one"
      >
        <X size={15} /> Reject
      </button>
      <button
        type="button"
        onClick={() => all(acceptChange)}
        disabled={!changes.length}
        title="Accept all changes"
      >
        <CheckCheck size={15} /> Accept all
      </button>
      <button
        type="button"
        onClick={() => all(rejectChange)}
        disabled={!changes.length}
        title="Reject all changes"
      >
        Reject all
      </button>
    </div>
  );
}
