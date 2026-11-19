// Track changes while typing: the editor's beforeinput events turned into
// tracked insertions and deletions (see trackChanges.ts) at the selection.

import { type ChangeMeta, trackedDelete, trackedInsert } from "./trackChanges";

/** The name changes are signed with: the one comments use. */
export function changeMeta(): ChangeMeta {
  let author = "You";
  try {
    author = localStorage.getItem("letters-comment-author") || "You";
  } catch {
    /* private mode */
  }
  return { author, date: new Date().toISOString() };
}

/** How far a delete key reaches, by input type. */
function reach(
  inputType: string,
): { backward: boolean; unit: "character" | "word" | "lineboundary" } | null {
  const m = /^delete(Content|Word|SoftLine|HardLine)?(Backward|Forward)$/.exec(
    inputType,
  );
  if (!m) return null;
  const unit =
    m[1] === "Word"
      ? "word"
      : m[1] === "SoftLine" || m[1] === "HardLine"
        ? "lineboundary"
        : "character";
  return { backward: m[2] === "Backward", unit };
}

const place = (sel: Selection, at: { node: Node; offset: number }) => {
  const r = document.createRange();
  r.setStart(at.node, at.offset);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
};

/** Type `text` at the selection as a tracked change (selected text is deleted). */
export function trackedTyping(root: HTMLElement, text: string): void {
  const sel = document.getSelection();
  if (!sel?.rangeCount) return;
  const meta = changeMeta();
  const range = sel.getRangeAt(0);
  let at = { node: range.startContainer, offset: range.startOffset };
  if (!range.collapsed) at = trackedDelete(root, range, meta, false);
  place(sel, trackedInsert(root, at, text, meta));
}

/**
 * Handle one beforeinput with Track changes on. Returns true when it was
 * handled (the caller cancels the browser's own edit): typing and
 * deleting text. New paragraphs and formatting go through as usual.
 */
export function trackInput(root: HTMLElement, e: InputEvent): boolean {
  const sel = document.getSelection();
  if (!sel?.rangeCount || !root.contains(sel.anchorNode)) return false;
  if (
    (e.inputType === "insertText" || e.inputType === "insertReplacementText") &&
    e.data
  ) {
    trackedTyping(root, e.data);
    return true;
  }
  if (e.inputType === "deleteByCut" || e.inputType === "deleteByDrag") {
    if (sel.isCollapsed) return true;
    place(sel, trackedDelete(root, sel.getRangeAt(0), changeMeta(), true));
    return true;
  }
  const r = reach(e.inputType);
  if (!r) return false;
  if (sel.isCollapsed) {
    sel.modify("extend", r.backward ? "backward" : "forward", r.unit);
    if (sel.isCollapsed) return true;
  }
  const range = sel.getRangeAt(0);
  const caret = trackedDelete(root, range, changeMeta(), r.backward);
  // Nothing deleted (say, at the start of a paragraph): just move
  place(sel, caret);
  return true;
}
