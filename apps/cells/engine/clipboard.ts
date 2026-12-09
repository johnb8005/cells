// Spreadsheet clipboard: keeps a rich internal copy (formulas + formats) next
// to the plain-text TSV written to the system clipboard. When the pasted text
// matches what we last copied, we paste the rich version with formula
// references rebased (copy) or kept intact (cut) — Google Sheets semantics.

import { Cell, CellRange } from "./types";
import { store } from "./store";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { selection } from "./selection";
import {
  adjustFormulaReferences,
  toTSV,
  transposeFormula,
} from "./formulaUtils";
import {
  applyCellData,
  normalizeRange,
  unionRange,
  parseUserInput,
} from "./cellOps";
import { clipboardGrid } from "./pasteParse";

export type ClipboardMode = "copy" | "cut";

/** Edit > Paste special: values only, format only, or transposed. */
export type PasteSpecial = "values" | "formats" | "transpose";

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
   * clipboard read permission is unavailable). `systemHtml` is the clipboard's
   * HTML, when there is any: a table in it (from a web page, Excel, Google
   * Sheets or Numbers) is pasted cell for cell.
   */
  paste(
    systemText: string | null,
    special?: PasteSpecial,
    systemHtml?: string | null,
  ): void {
    const target = selection.getActiveCell();

    // Fall back to the internal clipboard when the system clipboard is
    // unreadable (permission denied, empty) or holds exactly what we copied
    const useInternal =
      this.internal !== null &&
      (systemText === null ||
        (systemText.trim() === "" && !systemHtml) ||
        systemText === this.internal.tsv);

    if (useInternal && this.internal) {
      this.pasteInternal(target.row, target.col, special);
    } else if ((systemText || systemHtml) && special !== "formats") {
      this.pasteExternal(
        target.row,
        target.col,
        clipboardGrid(systemText ?? "", systemHtml),
        special,
      );
    }
  }

  private pasteInternal(
    targetRow: number,
    targetCol: number,
    special?: PasteSpecial,
  ): void {
    const clip = this.internal!;
    // Transposed: source row r, column c lands at row c, column r
    const transpose = special === "transpose";
    const srcRows = clip.cells.length;
    const srcCols = clip.cells[0]?.length ?? 0;
    const rows = transpose ? srcCols : srcRows;
    const cols = transpose ? srcRows : srcCols;
    if (rows === 0 || cols === 0) return;
    const source = (r: number, c: number) =>
      transpose ? clip.cells[c][r] : clip.cells[r][c];
    // Values and formats leave the copied cells where they are
    const moves = clip.mode === "cut" && !special;

    const deltaRow = targetRow - clip.origin.row;
    const deltaCol = targetCol - clip.origin.col;

    const targetRange: CellRange = {
      start: { row: targetRow, col: targetCol },
      end: { row: targetRow + rows - 1, col: targetCol + cols - 1 },
    };
    const captureRange = moves
      ? unionRange(clip.range, targetRange)
      : targetRange;

    history.startCapture(captureRange);

    if (moves) {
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
        const src = source(r, c);
        const row = targetRow + r;
        const col = targetCol + c;
        const existing = store.getCell(row, col);
        if (special === "formats") {
          // Only the look changes; contents stay
          const format = src?.format ? { ...src.format } : undefined;
          if (existing || format) {
            store.restoreCell(row, col, {
              ...(existing ?? { value: null }),
              format,
            });
          }
          continue;
        }
        if (special === "values") {
          // Results, not formulas; the target keeps its look, plus the
          // number format the value needs (a date stays a date)
          const value = src?.formula
            ? (src.computedValue ?? null)
            : (src?.value ?? null);
          const numberFormat = src?.format?.numberFormat;
          applyCellData(row, col, {
            value,
            format:
              numberFormat && !existing?.format?.numberFormat
                ? { ...existing?.format, numberFormat }
                : existing?.format,
          });
          continue;
        }
        if (!src) {
          applyCellData(row, col, undefined);
          continue;
        }
        let formula = src.formula;
        if (formula && clip.mode === "copy") {
          // Cut keeps references intact; copy shifts relative ones
          formula = transpose
            ? transposeFormula(
                formula,
                { ...clip.origin, rows: srcRows, cols: srcCols },
                { row: targetRow, col: targetCol },
              )
            : adjustFormulaReferences(formula, deltaRow, deltaCol);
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
    if (moves) {
      this.clearMarker();
    }
  }

  private pasteExternal(
    targetRow: number,
    targetCol: number,
    pasted: string[][],
    special?: PasteSpecial,
  ): void {
    let grid = pasted;
    if (grid.length === 0) return;
    if (special === "transpose") {
      const width = Math.max(...grid.map((r) => r.length));
      grid = Array.from({ length: width }, (_, c) =>
        grid.map((row) => row[c] ?? ""),
      );
    }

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
