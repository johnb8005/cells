// Spreadsheet clipboard: keeps a rich internal copy (formulas + formats) next
// to the plain-text TSV written to the system clipboard. When the pasted text
// matches what we last copied, we paste the rich version with formula
// references rebased (copy) or kept intact (cut) — Google Sheets semantics.

import { Cell, CellRange } from "./types";
import { store } from "./store";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { selection } from "./selection";
import { adjustFormulaReferences, toTSV, parseTSV } from "./formulaUtils";
import {
  applyCellData,
  normalizeRange,
  unionRange,
  parseUserInput,
} from "./cellOps";

export type ClipboardMode = "copy" | "cut";

interface InternalClipboard {
  cells: (Cell | undefined)[][];
  origin: { row: number; col: number };
  range: CellRange;
  mode: ClipboardMode;
  tsv: string;
}

type Listener = () => void;

class SpreadsheetClipboard {
  private internal: InternalClipboard | null = null;
  private listeners: Set<Listener> = new Set();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  /** The range to draw the dashed "marching ants" marquee around, if any. */
  getMarker(): { range: CellRange; mode: ClipboardMode } | null {
    if (!this.internal) return null;
    return { range: this.internal.range, mode: this.internal.mode };
  }

  clearMarker(): void {
    if (this.internal) {
      this.internal = null;
      this.notify();
    }
  }

  /**
   * Snapshot the current selection for copy/cut and return the TSV text the
   * caller should place on the system clipboard.
   */
  copy(mode: ClipboardMode): string {
    const range = selection.getEffectiveRange();
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);

    const cells: (Cell | undefined)[][] = [];
    const textRows: string[][] = [];
    for (let row = minRow; row <= maxRow; row++) {
      const cellRow: (Cell | undefined)[] = [];
      const textRow: string[] = [];
      for (let col = minCol; col <= maxCol; col++) {
        const cell = store.getCell(row, col);
        cellRow.push(
          cell
            ? { ...cell, format: cell.format ? { ...cell.format } : undefined }
            : undefined,
        );
        const value = cell?.formula ? cell.computedValue : cell?.value;
        textRow.push(value == null ? "" : String(value));
      }
      cells.push(cellRow);
      textRows.push(textRow);
    }

    const tsv = toTSV(textRows);
    this.internal = {
      cells,
      origin: { row: minRow, col: minCol },
      range: {
        start: { row: minRow, col: minCol },
        end: { row: maxRow, col: maxCol },
      },
      mode,
      tsv,
    };
    this.notify();
    return tsv;
  }

  /**
   * Paste at the active cell. `systemText` is the current system clipboard
   * text when available; pass null to force the internal clipboard (e.g. when
   * clipboard read permission is unavailable).
   */
  paste(systemText: string | null): void {
    const target = selection.getActiveCell();

    // Fall back to the internal clipboard when the system clipboard is
    // unreadable (permission denied, empty) or holds exactly what we copied
    const useInternal =
      this.internal !== null &&
      (systemText === null ||
        systemText.trim() === "" ||
        systemText === this.internal.tsv);

    if (useInternal && this.internal) {
      this.pasteInternal(target.row, target.col);
    } else if (systemText) {
      this.pasteExternal(target.row, target.col, systemText);
    }
  }

  private pasteInternal(targetRow: number, targetCol: number): void {
    const clip = this.internal!;
    const rows = clip.cells.length;
    const cols = clip.cells[0]?.length ?? 0;
    if (rows === 0 || cols === 0) return;

    const deltaRow = targetRow - clip.origin.row;
    const deltaCol = targetCol - clip.origin.col;

    const targetRange: CellRange = {
      start: { row: targetRow, col: targetCol },
      end: { row: targetRow + rows - 1, col: targetCol + cols - 1 },
    };
    const captureRange =
      clip.mode === "cut" ? unionRange(clip.range, targetRange) : targetRange;

    history.startCapture(captureRange);

    if (clip.mode === "cut") {
      // Remove source cells first (the snapshot holds their data)
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(clip.range);
      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          formulaEngine.setCellValue(row, col, null);
          store.restoreCell(row, col, undefined);
        }
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const src = clip.cells[r][c];
        const row = targetRow + r;
        const col = targetCol + c;
        if (!src) {
          applyCellData(row, col, undefined);
          continue;
        }
        let formula = src.formula;
        if (formula && clip.mode === "copy") {
          // Cut keeps references intact; copy shifts relative ones
          formula = adjustFormulaReferences(formula, deltaRow, deltaCol);
        }
        applyCellData(row, col, {
          value: src.value,
          formula,
          format: src.format ? { ...src.format } : undefined,
        });
      }
    }

    history.endCapture(captureRange);

    selection.setSelection(targetRange);
    if (clip.mode === "cut") {
      this.clearMarker();
    }
  }

  private pasteExternal(
    targetRow: number,
    targetCol: number,
    text: string,
  ): void {
    const grid = parseTSV(text);
    if (grid.length === 0) return;

    const rows = grid.length;
    const cols = Math.max(...grid.map((r) => r.length));
    const targetRange: CellRange = {
      start: { row: targetRow, col: targetCol },
      end: { row: targetRow + rows - 1, col: targetCol + cols - 1 },
    };

    history.startCapture(targetRange);

    grid.forEach((rowValues, r) => {
      rowValues.forEach((raw, c) => {
        if (raw === "") return; // Don't clobber cells with empty external values
        const row = targetRow + r;
        const col = targetCol + c;
        const existingFormat = store.getCell(row, col)?.format;
        applyCellData(row, col, {
          ...parseUserInput(raw),
          format: existingFormat,
        });
      });
    });

    history.endCapture(targetRange);
    selection.setSelection(targetRange);
  }
}

export const clipboard = new SpreadsheetClipboard();
