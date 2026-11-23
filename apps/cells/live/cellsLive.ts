// Keeps the open workbook in step with everyone else editing it, over a
// live channel (see packages/zk/zkLive.ts).
//
// After every local change the workbook is compared with what was last
// sent or received, and the difference goes out as ops: changed cells,
// changed tab settings (sizes, merges, filters…), the list of tabs, and
// renames. Tabs are named by their name, since each browser gives a tab
// its own id when it reads the file.
//
// The server numbers ops in one order for everyone, and every client
// applies them in that order, last write wins. The one exception is what
// this browser changed and the server hasn't confirmed yet: a remote op
// doesn't overwrite it, because ours comes later in the order and will win
// everywhere else too. That's what makes everyone end up with the same
// workbook.
import { store } from "../engine/store";
import { formulaEngine } from "../engine/formulas";
import { generateUUID, type Cell, type Sheet } from "../engine/types";

export type CellsOp =
  /** Cells set (null: cleared) on one tab, by "row,col". */
  | { t: "cells"; sheet: string; cells: [string, Cell | null][] }
  /** Everything about a tab except its cells (JSON, see `sheetMeta`). */
  | { t: "sheet"; sheet: string; meta: string }
  /** The tabs, in order: missing ones are added, others removed. */
  | { t: "sheets"; names: string[] }
  | { t: "rename"; from: string; to: string };

/** Where ops go: returns the op's id, confirmed later through `receive`. */
export interface OpSink {
  send(op: CellsOp): string;
}

export interface ReceivedMeta {
  mine: boolean;
  id: string | null;
}

/** At most this many cells per op, to stay well under the server's limit. */
const CELLS_PER_OP = 2000;

interface SheetSnap {
  name: string;
  cells: Map<string, string>;
  meta: string;
}

/** A cell as sent: its contents and format, not what formulas computed. */
function plainCell(cell: Cell): Cell {
  const { computedValue: _computed, ...rest } = cell;
  return rest;
}

const cellText = (cell: Cell) => JSON.stringify(plainCell(cell));

/** Tab settings as JSON, Maps as arrays. */
export function sheetMeta(sheet: Sheet): string {
  const { id: _id, name: _name, cells: _cells, ...meta } = sheet;
  return JSON.stringify(meta, (_k, v) => (v instanceof Map ? [...v] : v));
}

function applyMeta(sheet: Sheet, json: string) {
  const meta = JSON.parse(json) as Record<string, unknown>;
  for (const key of Object.keys(sheet) as (keyof Sheet)[])
    if (key !== "id" && key !== "name" && key !== "cells") delete sheet[key];
  Object.assign(sheet, meta, {
    columnWidths: new Map((meta.columnWidths as [number, number][]) ?? []),
    rowHeights: new Map((meta.rowHeights as [number, number][]) ?? []),
  });
}

/** A new tab's settings, before anyone changed them. */
const EMPTY_META = sheetMeta({
  id: "",
  name: "",
  cells: new Map(),
  columnWidths: new Map(),
  rowHeights: new Map(),
});

const cellTarget = (sheet: string, key: string) => `c|${sheet}|${key}`;
const metaTarget = (sheet: string) => `m|${sheet}`;
const BOOK = "book";

export class CellsLiveSync {
  private snap = new Map<string, SheetSnap>();
  private names: string[] = [];
  private workbook = store.getWorkbook();
  private revision = -1;
  private applying = false;
  private suspended = false;
  /** What each unconfirmed local op touched, and how many ops touch each. */
  private pendingOps = new Map<string, string[]>();
  private pendingCount = new Map<string, number>();
  private inbox: CellsOp[] = [];
  private scheduled = false;

  constructor(
    private sink: OpSink,
    /** Viewers follow but don't send. */
    private canWrite: () => boolean = () => true,
  ) {
    this.reset();
  }

  /** Take the workbook as it is now as the common starting point. */
  reset(): void {
    this.workbook = store.getWorkbook();
    this.snap.clear();
    for (const sheet of this.workbook.sheets)
      this.snap.set(sheet.id, this.snapshot(sheet));
    this.names = this.workbook.sheets.map((s) => s.name);
    this.revision = store.getRevision();
  }

  /** Stop comparing while the workbook is being replaced (reopening it). */
  suspend(): void {
    this.suspended = true;
  }

  resume(): void {
    this.suspended = false;
    this.reset();
  }

  /** Unconfirmed local ops. */
  pending(): number {
    return this.pendingOps.size;
  }

  private snapshot(sheet: Sheet): SheetSnap {
    const cells = new Map<string, string>();
    sheet.cells.forEach((cell, key) => cells.set(key, cellText(cell)));
    return { name: sheet.name, cells, meta: sheetMeta(sheet) };
  }

  // ---- Local changes ----

  /** Call after the store changed: sends what's different. */
  localChanged(): void {
    if (this.applying || this.suspended) return;
    if (store.getWorkbook() !== this.workbook) {
      // Another workbook was loaded: nothing to send
      this.reset();
      return;
    }
    if (store.getRevision() === this.revision) return;
    this.revision = store.getRevision();
    const write = this.canWrite();
    const wb = this.workbook;
    const ops: [CellsOp, string[]][] = [];

    // Renames first, then the list of tabs, so cells land on the right one
    for (const sheet of wb.sheets) {
      const prev = this.snap.get(sheet.id);
      if (prev && prev.name !== sheet.name) {
        ops.push([{ t: "rename", from: prev.name, to: sheet.name }, [BOOK]]);
        this.names = this.names.map((n) => (n === prev.name ? sheet.name : n));
      }
    }
    const names = wb.sheets.map((s) => s.name);
    if (names.join("\u0000") !== this.names.join("\u0000")) {
      ops.push([{ t: "sheets", names }, [BOOK]]);
      this.names = names;
    }

    const seen = new Set<string>();
    for (const sheet of wb.sheets) {
      seen.add(sheet.id);
      const prev = this.snap.get(sheet.id) ?? {
        name: sheet.name,
        cells: new Map<string, string>(),
        meta: EMPTY_META,
      };
      const next = new Map<string, string>();
      const changed: [string, Cell | null][] = [];
      sheet.cells.forEach((cell, key) => {
        const text = cellText(cell);
        next.set(key, text);
        if (prev.cells.get(key) !== text) changed.push([key, plainCell(cell)]);
      });
      prev.cells.forEach((_text, key) => {
        if (!next.has(key)) changed.push([key, null]);
      });
      for (let i = 0; i < changed.length; i += CELLS_PER_OP) {
        const part = changed.slice(i, i + CELLS_PER_OP);
        ops.push([
          { t: "cells", sheet: sheet.name, cells: part },
          part.map(([key]) => cellTarget(sheet.name, key)),
        ]);
      }
      const meta = sheetMeta(sheet);
      if (meta !== prev.meta)
        ops.push([
          { t: "sheet", sheet: sheet.name, meta },
          [metaTarget(sheet.name)],
        ]);
      this.snap.set(sheet.id, { name: sheet.name, cells: next, meta });
    }
    for (const id of [...this.snap.keys()])
      if (!seen.has(id)) this.snap.delete(id);

    if (!write) return;
    for (const [op, targets] of ops) {
      const id = this.sink.send(op);
      this.pendingOps.set(id, targets);
      for (const t of targets)
        this.pendingCount.set(t, (this.pendingCount.get(t) ?? 0) + 1);
    }
  }

  // ---- Remote changes ----

  /** An op from the channel, in the server's order. */
  receive(op: CellsOp, meta: ReceivedMeta): void {
    if (meta.mine || (meta.id && this.pendingOps.has(meta.id))) {
      this.confirm(meta.id);
      return;
    }
    this.inbox.push(op);
    if (this.scheduled) return;
    this.scheduled = true;
    // Ops that arrive together are applied together (one recalculation)
    queueMicrotask(() => this.flush());
  }

  private confirm(id: string | null) {
    if (!id) return;
    const targets = this.pendingOps.get(id);
    if (!targets) return;
    this.pendingOps.delete(id);
    for (const t of targets) {
      const n = (this.pendingCount.get(t) ?? 1) - 1;
      if (n <= 0) this.pendingCount.delete(t);
      else this.pendingCount.set(t, n);
    }
  }

  private isPending(target: string) {
    return this.pendingCount.has(target);
  }

  /** Apply what came in; returns whether anything changed. */
  flush(): boolean {
    this.scheduled = false;
    const ops = this.inbox;
    this.inbox = [];
    if (!ops.length || this.suspended) return false;
    // Bring our own unsent changes out first, so they count as pending
    this.localChanged();
    if (store.getWorkbook() !== this.workbook) return false;
    let changed = false;
    this.applying = true;
    try {
      for (const op of ops) changed = this.apply(op) || changed;
      if (changed) {
        formulaEngine.loadWorkbook();
        store.refresh(true);
      }
    } finally {
      this.applying = false;
      this.revision = store.getRevision();
    }
    return changed;
  }

  private sheetByName(name: string): Sheet | undefined {
    return this.workbook.sheets.find((s) => s.name === name);
  }

  private apply(op: CellsOp): boolean {
    const wb = this.workbook;
    switch (op.t) {
      case "rename": {
        if (this.isPending(BOOK)) return false;
        const sheet = this.sheetByName(op.from);
        if (!sheet || this.sheetByName(op.to)) return false;
        sheet.name = op.to;
        this.snap.get(sheet.id)!.name = op.to;
        this.names = this.names.map((n) => (n === op.from ? op.to : n));
        return true;
      }
      case "sheets": {
        if (this.isPending(BOOK) || !op.names.length) return false;
        const byName = new Map(wb.sheets.map((s) => [s.name, s]));
        const sheets = op.names.map((name) => {
          const existing = byName.get(name);
          if (existing) return existing;
          const sheet: Sheet = {
            id: generateUUID(),
            name,
            cells: new Map(),
            columnWidths: new Map(),
            rowHeights: new Map(),
          };
          this.snap.set(sheet.id, this.snapshot(sheet));
          return sheet;
        });
        for (const s of wb.sheets)
          if (!op.names.includes(s.name)) this.snap.delete(s.id);
        wb.sheets = sheets;
        if (!sheets.some((s) => s.id === wb.activeSheetId))
          wb.activeSheetId = sheets[0]!.id;
        this.names = [...op.names];
        return true;
      }
      case "cells": {
        const sheet = this.sheetByName(op.sheet);
        if (!sheet) return false;
        const snap = this.snap.get(sheet.id)!;
        let changed = false;
        for (const [key, cell] of op.cells) {
          if (this.isPending(cellTarget(op.sheet, key))) continue;
          if (cell) {
            const copy = plainCell(cell);
            sheet.cells.set(key, copy);
            snap.cells.set(key, cellText(copy));
          } else {
            sheet.cells.delete(key);
            snap.cells.delete(key);
          }
          changed = true;
        }
        return changed;
      }
      case "sheet": {
        const sheet = this.sheetByName(op.sheet);
        if (!sheet || this.isPending(metaTarget(op.sheet))) return false;
        applyMeta(sheet, op.meta);
        this.snap.get(sheet.id)!.meta = sheetMeta(sheet);
        return true;
      }
    }
  }
}
