// Undo/redo for the Letter editor.
//
// The browser's own contentEditable undo only knows about typing and
// execCommand; anything the editor changes in the DOM itself (styles,
// tables, images, find & replace) would be lost or corrupt it. So the
// editor keeps its own stack of snapshots (HTML + selection), taken before
// each change. Consecutive typing is grouped into one step.

export interface SavedSelection {
  anchor: number[];
  anchorOffset: number;
  focus: number[];
  focusOffset: number;
}

export interface Snapshot {
  html: string;
  selection: SavedSelection | null;
}

/** Child-index path from root to node, or null when node is outside root. */
export function nodePath(root: Node, node: Node): number[] | null {
  const path: number[] = [];
  let n: Node | null = node;
  while (n && n !== root) {
    const parent: Node | null = n.parentNode;
    if (!parent) return null;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, n));
    n = parent;
  }
  return n === root ? path : null;
}

export function nodeAtPath(root: Node, path: number[]): Node | null {
  let n: Node | null = root;
  for (const i of path) {
    n = n?.childNodes[i] ?? null;
    if (!n) return null;
  }
  return n;
}

export function saveSelection(
  root: Node,
  sel: Selection | null,
): SavedSelection | null {
  if (!sel || !sel.anchorNode || !sel.focusNode) return null;
  const anchor = nodePath(root, sel.anchorNode);
  const focus = nodePath(root, sel.focusNode);
  if (!anchor || !focus) return null;
  return {
    anchor,
    anchorOffset: sel.anchorOffset,
    focus,
    focusOffset: sel.focusOffset,
  };
}

function clampOffset(node: Node, offset: number) {
  const max =
    node.nodeType === 3 ? (node as Text).length : node.childNodes.length;
  return Math.min(offset, max);
}

export function restoreSelection(
  root: Node,
  saved: SavedSelection | null,
): boolean {
  if (!saved) return false;
  const anchor = nodeAtPath(root, saved.anchor);
  const focus = nodeAtPath(root, saved.focus);
  const sel = root.ownerDocument?.getSelection();
  if (!anchor || !focus || !sel) return false;
  sel.setBaseAndExtent(
    anchor,
    clampOffset(anchor, saved.anchorOffset),
    focus,
    clampOffset(focus, saved.focusOffset),
  );
  return true;
}

const TYPING_GROUP_MS = 1000;

export class EditHistory {
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private typingOpen = false;
  private typingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private getRoot: () => HTMLElement | null,
    private limit = 100,
  ) {}

  private snapshot(): Snapshot | null {
    const root = this.getRoot();
    if (!root) return null;
    return {
      html: root.innerHTML,
      selection: saveSelection(root, root.ownerDocument.getSelection()),
    };
  }

  private push(stack: Snapshot[], snap: Snapshot) {
    const top = stack[stack.length - 1];
    if (top && top.html === snap.html) return; // nothing changed since
    stack.push(snap);
    if (stack.length > this.limit) stack.shift();
  }

  /** Call before a change: the current state becomes an undo step. */
  record() {
    this.breakTyping();
    const snap = this.snapshot();
    if (!snap) return;
    this.push(this.undoStack, snap);
    this.redoStack = [];
  }

  /** Call before each keystroke edit; a burst of typing is one step. */
  recordTyping() {
    if (!this.typingOpen) {
      this.record();
      this.typingOpen = true;
    }
    if (this.typingTimer) clearTimeout(this.typingTimer);
    this.typingTimer = setTimeout(() => this.breakTyping(), TYPING_GROUP_MS);
  }

  /** End the current typing group (selection moved, command run). */
  breakTyping() {
    this.typingOpen = false;
    if (this.typingTimer) clearTimeout(this.typingTimer);
    this.typingTimer = null;
  }

  private apply(snap: Snapshot) {
    const root = this.getRoot();
    if (!root) return;
    root.innerHTML = snap.html;
    if (!restoreSelection(root, snap.selection)) root.focus();
  }

  undo(): boolean {
    this.breakTyping();
    const current = this.snapshot();
    if (!current) return false;
    // skip steps recorded before commands that changed nothing
    let snap = this.undoStack.pop();
    while (snap && snap.html === current.html) snap = this.undoStack.pop();
    if (!snap) return false;
    this.redoStack.push(current);
    this.apply(snap);
    return true;
  }

  redo(): boolean {
    this.breakTyping();
    const current = this.snapshot();
    if (!current) return false;
    let snap = this.redoStack.pop();
    while (snap && snap.html === current.html) snap = this.redoStack.pop();
    if (!snap) return false;
    this.undoStack.push(current);
    this.apply(snap);
    return true;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.breakTyping();
  }
}
