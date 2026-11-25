// Keeps the open Letter document in step with everyone else editing it,
// over a live channel (see packages/zk/zkLive.ts).
//
// A document is a list of blocks: the editor's top-level paragraphs,
// headings, lists and tables, each with an id of its own (its `data-b`
// attribute). After a local change the blocks are compared with the last
// ones and the difference goes out as ops: a block inserted after another,
// a block's new HTML, a block removed, or a document setting (title,
// header and footer, page setup).
//
// The server numbers ops in one order for everyone. Every client keeps the
// document as those ops leave it ("confirmed") plus its own ops the server
// hasn't confirmed yet, replayed on top. Since everyone applies the same
// ops in the same order to the same start, everyone ends up with the same
// document. Removed blocks stay as hidden markers, so a block inserted
// after one that someone else just removed still has its place.
//
// Two people typing in the same paragraph: each op carries the paragraph
// as it was, so a change to another part of it is merged rather than
// overwritten. Changes to the same words: the later one wins.

export interface Block {
  id: string;
  html: string;
}

export type MetaKey = "title" | "headerFooter" | "pageSetup";

export type LetterOp =
  /** A new block (or one moved) right after `after` (null: first). */
  | { t: "ins"; id: string; after: string | null; html: string }
  /** A block's new HTML; `prev` is what it was, to merge with others. */
  | { t: "put"; id: string; prev?: string; html: string }
  | { t: "del"; id: string }
  /** A document setting, as JSON (null: unset). */
  | { t: "meta"; key: MetaKey; value: string | null };

/** A block in the order, or the marker a removed one leaves. */
interface Entry {
  id: string;
  html: string;
  dead: boolean;
}

export interface DocState {
  entries: Entry[];
  meta: Partial<Record<MetaKey, string | null>>;
}

/** Above this, an edit is sent without `prev` (to stay under the server's limit). */
const MERGE_MAX = 128 * 1024;

export function emptyState(): DocState {
  return { entries: [], meta: {} };
}

export function stateOf(blocks: Block[], meta: DocState["meta"]): DocState {
  return {
    entries: blocks.map((b) => ({ ...b, dead: false })),
    meta: { ...meta },
  };
}

function cloneState(state: DocState): DocState {
  return {
    entries: state.entries.map((e) => ({ ...e })),
    meta: { ...state.meta },
  };
}

export function visible(state: DocState): Block[] {
  return state.entries
    .filter((e) => !e.dead)
    .map(({ id, html }) => ({ id, html }));
}

/** Where `a` and `b` differ: `a.slice(start, end)` became `text`. */
function splice(a: string, b: string) {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a[start] === b[start]) start++;
  let tail = 0;
  while (
    tail < max - start &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  // Never cut through a tag or an entity: take all of it
  const tagOpen = (s: string, i: number) =>
    s.lastIndexOf("<", i - 1) > s.lastIndexOf(">", i - 1);
  const entityOpen = (s: string, i: number) => {
    const amp = s.lastIndexOf("&", i - 1);
    return amp >= 0 && amp > s.lastIndexOf(";", i - 1) && i - amp < 12;
  };
  while (start > 0 && (tagOpen(a, start) || entityOpen(a, start))) {
    const back = Math.max(
      tagOpen(a, start) ? a.lastIndexOf("<", start - 1) : -1,
      entityOpen(a, start) ? a.lastIndexOf("&", start - 1) : -1,
    );
    start = back;
  }
  let end = a.length - tail;
  while (
    end > start &&
    end < a.length &&
    (tagOpen(a, end) || entityOpen(a, end))
  ) {
    const close = a.indexOf(tagOpen(a, end) ? ">" : ";", end);
    end = close < 0 ? a.length : close + 1;
  }
  end = Math.max(end, start);
  const bEnd = b.length - (a.length - end);
  return { start, end, text: b.slice(start, bEnd) };
}

/**
 * Apply the edit `prev` → `next` to `cur` (what the block is now, after
 * others' edits): where the two don't touch the same text, both stay.
 */
export function mergeEdit(cur: string, prev: string, next: string): string {
  if (cur === prev) return next;
  const mine = splice(prev, next);
  const theirs = splice(prev, cur);
  if (mine.end <= theirs.start)
    return cur.slice(0, mine.start) + mine.text + cur.slice(mine.end);
  if (mine.start >= theirs.end) {
    const shift = theirs.text.length - (theirs.end - theirs.start);
    return (
      cur.slice(0, mine.start + shift) + mine.text + cur.slice(mine.end + shift)
    );
  }
  return next;
}

/** Apply `op` to `state` (in place). */
export function applyOp(state: DocState, op: LetterOp): void {
  const at = (id: string) => state.entries.findIndex((e) => e.id === id);
  switch (op.t) {
    case "ins": {
      const old = at(op.id);
      if (old >= 0) state.entries.splice(old, 1);
      const anchor = op.after === null ? -1 : at(op.after);
      const index =
        op.after !== null && anchor < 0 ? state.entries.length : anchor + 1;
      state.entries.splice(index, 0, { id: op.id, html: op.html, dead: false });
      return;
    }
    case "put": {
      const entry = state.entries[at(op.id)];
      // Removed meanwhile: the removal stands
      if (!entry || entry.dead) return;
      entry.html =
        op.prev === undefined
          ? op.html
          : mergeEdit(entry.html, op.prev, op.html);
      return;
    }
    case "del": {
      const entry = state.entries[at(op.id)];
      if (entry) entry.dead = true;
      return;
    }
    case "meta":
      state.meta[op.key] = op.value;
      return;
  }
}

/** The longest run of `xs` that only goes up (indices into xs). */
function increasing(xs: number[]): Set<number> {
  const tails: number[] = [];
  const prev = new Array<number>(xs.length).fill(-1);
  for (let i = 0; i < xs.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[tails[mid]!]! < xs[i]!) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  }
  const keep = new Set<number>();
  for (
    let i = tails.length ? tails[tails.length - 1]! : -1;
    i >= 0;
    i = prev[i]!
  )
    keep.add(i);
  return keep;
}

/** The ops that turn blocks `from` into `to`. */
export function diffBlocks(from: Block[], to: Block[]): LetterOp[] {
  const ops: LetterOp[] = [];
  const before = new Map(from.map((b, i) => [b.id, { b, i }]));
  const kept = to.filter((b) => before.has(b.id));
  const stay = increasing(kept.map((b) => before.get(b.id)!.i));
  const staying = new Set([...stay].map((i) => kept[i]!.id));
  const now = new Set(to.map((b) => b.id));
  for (const b of from) if (!now.has(b.id)) ops.push({ t: "del", id: b.id });
  let after: string | null = null;
  for (const b of to) {
    const old = before.get(b.id);
    if (!old || !staying.has(b.id)) {
      ops.push({ t: "ins", id: b.id, after, html: b.html });
    } else if (old.b.html !== b.html) {
      ops.push(
        old.b.html.length + b.html.length > MERGE_MAX
          ? { t: "put", id: b.id, html: b.html }
          : { t: "put", id: b.id, prev: old.b.html, html: b.html },
      );
    }
    after = b.id;
  }
  return ops;
}

/** Where ops go: returns the op's id, confirmed later through `receive`. */
export interface OpSink {
  send(op: LetterOp): string;
}

export class LetterLiveSync {
  /** The document as the server's ops leave it. */
  private confirmed: DocState;
  /** Ours, not confirmed yet, in the order sent. */
  private pending: { id: string; op: LetterOp }[] = [];
  /** What this browser shows: confirmed, then pending. */
  private local: DocState;

  constructor(
    start: DocState,
    private sink: OpSink,
    /** Viewers follow but don't send. */
    private canWrite: () => boolean = () => true,
  ) {
    this.confirmed = cloneState(start);
    this.local = cloneState(start);
  }

  /** The document as everyone has agreed it is (for someone joining). */
  snapshot(): DocState {
    return cloneState(this.confirmed);
  }

  blocks(): Block[] {
    return visible(this.local);
  }

  meta(): DocState["meta"] {
    return this.local.meta;
  }

  /** Unconfirmed local ops. */
  unconfirmed(): number {
    return this.pending.length;
  }

  /** The document here is now `blocks` (and `meta`): send what changed. */
  localChanged(blocks: Block[], meta: DocState["meta"] = this.local.meta) {
    const ops = diffBlocks(visible(this.local), blocks);
    for (const key of Object.keys(meta) as MetaKey[])
      if ((meta[key] ?? null) !== (this.local.meta[key] ?? null))
        ops.push({ t: "meta", key, value: meta[key] ?? null });
    if (!ops.length) return;
    for (const op of ops) applyOp(this.local, op);
    if (!this.canWrite()) return;
    for (const op of ops) this.pending.push({ id: this.sink.send(op), op });
  }

  /**
   * An op from the channel, in the server's order. Returns whether what
   * this browser shows changed (then show `blocks()` and `meta()`).
   */
  receive(op: LetterOp, meta: { mine: boolean; id: string | null }): boolean {
    applyOp(this.confirmed, op);
    if (meta.mine) {
      const i = this.pending.findIndex((p) => p.id === meta.id);
      if (i >= 0) this.pending.splice(i, 1);
      return false;
    }
    // Ours go after theirs: start again from what's confirmed
    this.local = cloneState(this.confirmed);
    for (const { op } of this.pending) applyOp(this.local, op);
    return true;
  }
}
