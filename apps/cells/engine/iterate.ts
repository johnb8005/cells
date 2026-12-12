// Excel's iterative calculation for circular formulas. IronCalc reports a
// formula that depends on itself as #CIRC!. A workbook that turns on
// iteration (File > Options > Formulas) expects those formulas to be
// recalculated over and over from their last values until they settle, so
// a cap table whose notes convert at a price that depends on the notes
// shows numbers, not errors.
//
// The engine does this with scratch copies: a few cells that break every
// loop (loopBreakers) are held at their current values while a copy of
// each one's formula, with every reference made absolute, is worked out in
// an empty corner of the same sheet. One evaluation then works out the
// rest of the loops from the held values, and the copies' results become
// the held cells' new values, and so on until nothing moves more than the
// workbook's delta or the iteration count runs out.

import type { MarkedToken } from "@ironcalc/wasm";

/** A position-independent copy of a formula, or null if there isn't one. */
export function absoluteFormula(
  formula: string,
  tokens: MarkedToken[],
): string | null {
  // ROW() and COLUMN() with no argument depend on where the formula is
  if (/\b(ROW|COLUMN)\s*\(\s*\)/i.test(formula)) return null;
  let out = "";
  let at = 0;
  for (const { token, start, end } of tokens) {
    if (
      typeof token !== "object" ||
      token === null ||
      !("Reference" in token || "Range" in token)
    )
      continue;
    const text = formula.slice(start, end);
    const bang = text.lastIndexOf("!");
    const sheet = text.slice(0, bang + 1);
    const cells = text.slice(bang + 1);
    const parts = cells.split(":");
    // A whole column or row (A:A, 1:1) can't be pinned this way
    if (!parts.every((p) => /^\$?[A-Za-z]{1,3}\$?\d+$/.test(p))) return null;
    out += formula.slice(at, start) + sheet;
    out += parts
      .map((p) => p.replace(/^\$?([A-Za-z]{1,3})\$?(\d+)$/, "$$$1$$$2"))
      .join(":");
    at = end;
  }
  return out + formula.slice(at);
}

/** How far a value moved between two passes (Infinity if it changed kind). */
export function change(
  before: string | number | null,
  after: string | number | null,
): number {
  if (typeof before === "number" && typeof after === "number")
    return Math.abs(after - before);
  return before === after ? 0 : Infinity;
}

/** A block of cells a formula refers to (0-based, inclusive). */
export interface Area {
  sheet: number;
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/**
 * The cells a formula refers to directly. `sheetIndex` finds a sheet by
 * name; references to sheets it doesn't know are left out.
 */
export function areasOf(
  tokens: MarkedToken[],
  sheet: number,
  sheetIndex: (name: string) => number | undefined,
): Area[] {
  const out: Area[] = [];
  const onSheet = (name: unknown) =>
    typeof name === "string" ? sheetIndex(name) : sheet;
  for (const { token } of tokens) {
    if (typeof token !== "object" || token === null) continue;
    if ("Reference" in token) {
      const ref = token.Reference as {
        sheet?: string;
        row: number;
        column: number;
      };
      const s = onSheet(ref.sheet);
      if (s === undefined) continue;
      out.push({
        sheet: s,
        top: ref.row - 1,
        bottom: ref.row - 1,
        left: ref.column - 1,
        right: ref.column - 1,
      });
    } else if ("Range" in token) {
      const range = token.Range as {
        sheet?: string;
        left: { row: number; column: number };
        right: { row: number; column: number };
      };
      const s = onSheet(range.sheet);
      if (s === undefined) continue;
      out.push({
        sheet: s,
        top: Math.min(range.left.row, range.right.row) - 1,
        bottom: Math.max(range.left.row, range.right.row) - 1,
        left: Math.min(range.left.column, range.right.column) - 1,
        right: Math.max(range.left.column, range.right.column) - 1,
      });
    }
  }
  return out;
}

/** A circular cell: where it is, and what its formula refers to. */
export interface LoopCell {
  sheet: number;
  row: number;
  col: number;
  areas: Area[];
}

/**
 * A few cells that, held at a value, break every loop among `cells`: the
 * ones iteration works on. Everything else in the loops (and after them)
 * is then worked out from them in one pass, as Excel's calculation order
 * would. Greedy: in each tangle of cells that refer round to each other,
 * hold the cell with the most links in and out, until no tangle is left.
 */
export function loopBreakers(cells: LoopCell[]): number[] {
  const n = cells.length;
  const inside = (cell: LoopCell, a: Area) =>
    cell.sheet === a.sheet &&
    cell.row >= a.top &&
    cell.row <= a.bottom &&
    cell.col >= a.left &&
    cell.col <= a.right;
  // u → v: u's formula refers to v
  const edges: number[][] = cells.map((u) =>
    cells.flatMap((v, j) => (u.areas.some((a) => inside(v, a)) ? [j] : [])),
  );
  const held = new Set<number>();
  for (;;) {
    const tangles = stronglyConnected(n, edges, held).filter(
      (c) => c.length > 1 || edges[c[0]!]!.includes(c[0]!),
    );
    if (!tangles.length) break;
    for (const tangle of tangles) {
      const members = new Set(tangle);
      let best = tangle[0]!;
      let bestScore = -1;
      for (const u of tangle) {
        const out = edges[u]!.filter((v) => members.has(v)).length;
        const into = tangle.filter((w) => edges[w]!.includes(u)).length;
        if (out * into > bestScore) {
          best = u;
          bestScore = out * into;
        }
      }
      held.add(best);
    }
  }
  return [...held].sort((a, b) => a - b);
}

/** Tarjan's strongly connected components, leaving out `removed` nodes. */
function stronglyConnected(
  n: number,
  edges: number[][],
  removed: Set<number>,
): number[][] {
  const index = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const out: number[][] = [];
  let next = 0;
  for (let root = 0; root < n; root++) {
    if (removed.has(root) || index[root] !== -1) continue;
    // Iterative depth-first search: [node, next edge to look at]
    const work: [number, number][] = [[root, 0]];
    index[root] = low[root] = next++;
    stack.push(root);
    onStack[root] = true;
    while (work.length) {
      const top = work[work.length - 1]!;
      const [u, i] = top;
      const targets = edges[u]!;
      if (i < targets.length) {
        top[1]++;
        const v = targets[i]!;
        if (removed.has(v)) continue;
        if (index[v] === -1) {
          index[v] = low[v] = next++;
          stack.push(v);
          onStack[v] = true;
          work.push([v, 0]);
        } else if (onStack[v]) low[u] = Math.min(low[u]!, index[v]!);
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1]![0];
        low[parent] = Math.min(low[parent]!, low[u]!);
      }
      if (low[u] === index[u]) {
        const component: number[] = [];
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          component.push(w);
        } while (w !== u);
        out.push(component);
      }
    }
  }
  return out;
}
