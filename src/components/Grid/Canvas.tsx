import React, { useRef, useEffect, useCallback, useState } from "react";
import { store } from "../../engine/store";
import { selection } from "../../engine/selection";
import { formulaEngine } from "../../engine/formulas";
import { clipboard } from "../../engine/clipboard";
import {
  clearRangeContents,
  fillRange,
  fillDown,
  fillRight,
  cellHasContent,
  getDataBounds,
  normalizeRange,
  unionRange,
  FillDirection,
} from "../../engine/cellOps";
import { findJumpTarget } from "../../engine/formulaUtils";
import {
  type Cell,
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_ROW_HEIGHT,
  colToLetter,
  FormulaReference,
  CellRange,
} from "../../engine/types";
import { themeStore } from "../../theme/themeStore";
import { localeStore } from "../../engine/localeStore";
import { ContextMenu, ContextMenuPosition } from "../ContextMenu";
import "./Canvas.css";

// The number format to display a cell with: its own, or for a formula whose
// result is a date (TODAY(), DATE()...), that date kind
function displayFormat(
  cell: Cell,
  row: number,
  col: number,
): string | undefined {
  return (
    cell.format?.numberFormat ??
    (cell.formula ? formulaEngine.getDateKind(row, col) : undefined)
  );
}

const HEADER_HEIGHT = 24;
const HEADER_WIDTH = 50;
const MAX_ROWS = 10000;
const MAX_COLS = 1000;

// Get CSS variable value from computed style
function getCSSVar(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
}

// Get all theme colors at once for efficient canvas rendering
function getThemeColors() {
  return {
    bgPrimary: getCSSVar("--bg-primary") || "#ffffff",
    bgSecondary: getCSSVar("--bg-secondary") || "#f8f9fa",
    gridLine: getCSSVar("--grid-line") || "#e2e2e2",
    gridHeaderBg: getCSSVar("--grid-header-bg") || "#f8f9fa",
    gridHeaderText: getCSSVar("--grid-header-text") || "#5f6368",
    textPrimary: getCSSVar("--text-primary") || "#202124",
    accentPrimary: getCSSVar("--accent-primary") || "#1a73e8",
    accentSecondary: getCSSVar("--accent-secondary") || "#e8f0fe",
    accentError: getCSSVar("--accent-error") || "#ea4335",
    selectionBg:
      getCSSVar("--grid-cell-selected") || "rgba(26, 115, 232, 0.15)",
  };
}

interface CanvasGridProps {
  onCellEdit: (row: number, col: number, initialValue?: string) => void;
  onSelectionChange: () => void;
  /** Click while editing a formula. Returns true if it inserted a reference. */
  onCellClick?: (row: number, col: number, shiftKey?: boolean) => boolean;
  onRangeSelect?: (
    startRow: number,
    startCol: number,
    endRow: number,
    endCol: number,
  ) => void;
  onRangeSelectEnd?: () => void;
  onCancelRangeSelect?: () => void;
  onScrollChange?: (x: number, y: number) => void;
  isEditingFormula?: boolean;
  formulaRefs?: FormulaReference[];
  formulaSelectingRange?: {
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null;
}

export function CanvasGrid({
  onCellEdit,
  onSelectionChange,
  onCellClick,
  onRangeSelect,
  onRangeSelectEnd,
  onCancelRangeSelect,
  onScrollChange,
  isEditingFormula,
  formulaRefs = [],
  formulaSelectingRange,
}: CanvasGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Track formula range selection (for drag-to-select ranges while editing formulas)
  const [formulaRangeStart, setFormulaRangeStart] = useState<{
    row: number;
    col: number;
  } | null>(null);
  const [isSelectingFormulaRange, setIsSelectingFormulaRange] = useState(false);
  const [scrollX, setScrollX] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [version, setVersion] = useState(0);

  // Resize state
  const [resizing, setResizing] = useState<{
    type: "col" | "row";
    index: number;
    startPos: number;
    startSize: number;
  } | null>(null);
  const [cursor, setCursor] = useState("default");

  // Fill handle drag state
  const [isFillDragging, setIsFillDragging] = useState(false);
  const [fillPreview, setFillPreview] = useState<CellRange | null>(null);
  const fillDragRef = useRef<{
    source: CellRange;
    target: CellRange | null;
    direction: FillDirection | null;
  } | null>(null);

  // Header drag-select state
  const headerDragRef = useRef<{ type: "row" | "col"; anchor: number } | null>(
    null,
  );

  // Theme colors
  const [themeColors, setThemeColors] = useState(getThemeColors);

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    position: ContextMenuPosition;
    row: number;
    col: number;
  } | null>(null);

  const dimensionsRef = useRef(dimensions);
  useEffect(() => {
    dimensionsRef.current = dimensions;
  }, [dimensions]);

  // Subscribe to theme changes
  useEffect(() => {
    const updateColors = () => setThemeColors(getThemeColors());
    return themeStore.subscribe(updateColors);
  }, []);

  // Subscribe to locale changes (re-render to update number formatting)
  useEffect(() => {
    return localeStore.subscribe(() => setVersion((v) => v + 1));
  }, []);

  // Subscribe to store, selection and clipboard-marker changes
  useEffect(() => {
    const unsubStore = store.subscribe(() => setVersion((v) => v + 1));
    const unsubSelection = selection.subscribe(() => {
      setVersion((v) => v + 1);
      onSelectionChange();
    });
    const unsubClipboard = clipboard.subscribe(() => setVersion((v) => v + 1));
    return () => {
      unsubStore();
      unsubSelection();
      unsubClipboard();
    };
  }, [onSelectionChange]);

  // Handle resize
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setDimensions({
          width: rect.width,
          height: rect.height,
        });
      }
    };

    // Initial size after mount
    requestAnimationFrame(() => {
      updateSize();
      // Auto-focus the canvas
      canvasRef.current?.focus();
    });

    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Get column X position
  const getColX = useCallback((col: number): number => {
    let x = HEADER_WIDTH;
    for (let c = 0; c < col; c++) {
      x += store.getColumnWidth(c);
    }
    return x;
  }, []);

  // Get row Y position
  const getRowY = useCallback((row: number): number => {
    let y = HEADER_HEIGHT;
    for (let r = 0; r < row; r++) {
      y += store.getRowHeight(r);
    }
    return y;
  }, []);

  // Report scroll position so the cell editor overlay stays aligned
  useEffect(() => {
    onScrollChange?.(scrollX, scrollY);
  }, [scrollX, scrollY, onScrollChange]);

  // Keep the selection focus cell visible (scroll-follow for keyboard navigation)
  useEffect(() => {
    const unsub = selection.subscribe(() => {
      const { width, height } = dimensionsRef.current;
      if (width === 0 || height === 0) return;

      const range = selection.getSelectionRange();
      const focus = range ? range.end : selection.getActiveCell();
      const cellX = getColX(focus.col);
      const cellY = getRowY(focus.row);
      const cellW = store.getColumnWidth(focus.col);
      const cellH = store.getRowHeight(focus.row);

      setScrollX((prev) => {
        if (cellX - HEADER_WIDTH < prev)
          return Math.max(0, cellX - HEADER_WIDTH);
        if (cellX + cellW - prev > width) return cellX + cellW - width;
        return prev;
      });
      setScrollY((prev) => {
        if (cellY - HEADER_HEIGHT < prev)
          return Math.max(0, cellY - HEADER_HEIGHT);
        if (cellY + cellH - prev > height) return cellY + cellH - height;
        return prev;
      });
    });
    return unsub;
  }, [getColX, getRowY]);

  // Check if mouse is on a column resize handle
  const getColResizeHandle = useCallback(
    (x: number, y: number): number | null => {
      if (y > HEADER_HEIGHT) return null; // Only in header
      const adjustedX = x + scrollX;
      let colX = HEADER_WIDTH;
      for (let col = 0; col < 100; col++) {
        colX += store.getColumnWidth(col);
        if (Math.abs(adjustedX - colX) < 5) {
          return col;
        }
        if (colX > adjustedX + 50) break;
      }
      return null;
    },
    [scrollX],
  );

  // Check if mouse is on a row resize handle
  const getRowResizeHandle = useCallback(
    (x: number, y: number): number | null => {
      if (x > HEADER_WIDTH) return null; // Only in header
      const adjustedY = y + scrollY;
      let rowY = HEADER_HEIGHT;
      for (let row = 0; row < 1000; row++) {
        rowY += store.getRowHeight(row);
        if (Math.abs(adjustedY - rowY) < 5) {
          return row;
        }
        if (rowY > adjustedY + 50) break;
      }
      return null;
    },
    [scrollY],
  );

  const getColAtX = useCallback(
    (x: number): number => {
      const adjustedX = Math.max(HEADER_WIDTH, x + scrollX);
      let col = 0;
      let currentX = HEADER_WIDTH;
      while (
        currentX + store.getColumnWidth(col) < adjustedX &&
        col < MAX_COLS
      ) {
        currentX += store.getColumnWidth(col);
        col++;
      }
      return col;
    },
    [scrollX],
  );

  const getRowAtY = useCallback(
    (y: number): number => {
      const adjustedY = Math.max(HEADER_HEIGHT, y + scrollY);
      let row = 0;
      let currentY = HEADER_HEIGHT;
      while (currentY + store.getRowHeight(row) < adjustedY && row < MAX_ROWS) {
        currentY += store.getRowHeight(row);
        row++;
      }
      return row;
    },
    [scrollY],
  );

  // Find cell at position
  const getCellAtPosition = useCallback(
    (x: number, y: number): { row: number; col: number } | null => {
      if (x + scrollX < HEADER_WIDTH || y + scrollY < HEADER_HEIGHT) {
        return null;
      }
      return { row: getRowAtY(y), col: getColAtX(x) };
    },
    [scrollX, scrollY, getColAtX, getRowAtY],
  );

  // Check if mouse is over the selection's fill handle (bottom-right corner)
  const isOnFillHandle = useCallback(
    (x: number, y: number): boolean => {
      const range = selection.getEffectiveRange();
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
      let cornerX = getColX(minCol) - scrollX;
      let cornerY = getRowY(minRow) - scrollY;
      for (let c = minCol; c <= maxCol; c++) cornerX += store.getColumnWidth(c);
      for (let r = minRow; r <= maxRow; r++) cornerY += store.getRowHeight(r);
      return Math.abs(x - cornerX) <= 5 && Math.abs(y - cornerY) <= 5;
    },
    [getColX, getRowY, scrollX, scrollY],
  );

  // Auto-fit a column width to its content (double-click on the resize handle)
  const autofitColumn = useCallback((col: number) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    let max = 40;
    store.getAllCells().forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      if (c !== col) return;
      const rawValue =
        cell.formula && cell.computedValue !== undefined
          ? cell.computedValue
          : cell.value;
      const text = formulaEngine.formatValue(
        rawValue,
        displayFormat(cell, r, col),
      );
      if (!text) return;
      let fontStyle = "";
      if (cell.format?.bold) fontStyle += "bold ";
      if (cell.format?.italic) fontStyle += "italic ";
      const fontSize = cell.format?.fontSize || DEFAULT_FONT_SIZE;
      const fontFamily = cell.format?.fontFamily || DEFAULT_FONT_FAMILY;
      ctx.font = `${fontStyle}${fontSize}px ${fontFamily}`;
      max = Math.max(max, ctx.measureText(text).width + 12);
    });
    store.setColumnWidth(col, Math.min(500, Math.ceil(max)));
  }, []);

  // Draw a dashed rectangle around a cell range
  const strokeRangeDashed = useCallback(
    (ctx: CanvasRenderingContext2D, range: CellRange, color: string) => {
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
      const x = getColX(minCol) - scrollX;
      const y = getRowY(minRow) - scrollY;
      let w = 0;
      let h = 0;
      for (let c = minCol; c <= maxCol; c++) w += store.getColumnWidth(c);
      for (let r = minRow; r <= maxRow; r++) h += store.getRowHeight(r);

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.setLineDash([]);
    },
    [getColX, getRowY, scrollX, scrollY],
  );

  // Draw the grid
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width, height } = dimensions;
    if (width === 0 || height === 0) return;

    const dpr = window.devicePixelRatio || 1;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear
    ctx.fillStyle = themeColors.bgPrimary;
    ctx.fillRect(0, 0, width, height);

    // Calculate visible range
    let startCol = 0;
    let x = HEADER_WIDTH - scrollX;
    while (x + store.getColumnWidth(startCol) < 0 && startCol < MAX_COLS) {
      x += store.getColumnWidth(startCol);
      startCol++;
    }

    let endCol = startCol;
    while (x < width && endCol < MAX_COLS) {
      x += store.getColumnWidth(endCol);
      endCol++;
    }

    let startRow = 0;
    let y = HEADER_HEIGHT - scrollY;
    while (y + store.getRowHeight(startRow) < 0 && startRow < MAX_ROWS) {
      y += store.getRowHeight(startRow);
      startRow++;
    }

    let endRow = startRow;
    while (y < height && endRow < MAX_ROWS) {
      y += store.getRowHeight(endRow);
      endRow++;
    }

    const activeCell = selection.getActiveCell();
    const selectionRange = selection.getEffectiveRange();

    // Draw cells
    ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
    ctx.textBaseline = "middle";

    for (let row = startRow; row <= endRow; row++) {
      for (let col = startCol; col <= endCol; col++) {
        const cellX = getColX(col) - scrollX;
        const cellY = getRowY(row) - scrollY;
        const cellWidth = store.getColumnWidth(col);
        const cellHeight = store.getRowHeight(row);

        // Cell background
        const cell = store.getCell(row, col);
        const isSelected = selection.isCellSelected(row, col);
        const isActive = selection.isCellActive(row, col);

        if (cell?.format?.backgroundColor) {
          ctx.fillStyle = cell.format.backgroundColor;
          ctx.fillRect(cellX, cellY, cellWidth, cellHeight);
        }
        // Draw selection fill (light blue) for selected cells
        if (isSelected && !isActive) {
          ctx.fillStyle = themeColors.selectionBg;
          ctx.fillRect(cellX, cellY, cellWidth, cellHeight);
        }

        // Default cell border (grid lines)
        ctx.strokeStyle = themeColors.gridLine;
        ctx.lineWidth = 1;
        ctx.strokeRect(cellX + 0.5, cellY + 0.5, cellWidth, cellHeight);

        // Custom cell borders (user-defined)
        if (
          cell?.format &&
          (cell.format.borderTop ||
            cell.format.borderBottom ||
            cell.format.borderLeft ||
            cell.format.borderRight)
        ) {
          const fmt = cell.format;
          ctx.lineWidth = 2;

          if (fmt.borderTop) {
            ctx.strokeStyle = fmt.borderTop;
            ctx.beginPath();
            ctx.moveTo(cellX, cellY + 1);
            ctx.lineTo(cellX + cellWidth, cellY + 1);
            ctx.stroke();
          }
          if (fmt.borderBottom) {
            ctx.strokeStyle = fmt.borderBottom;
            ctx.beginPath();
            ctx.moveTo(cellX, cellY + cellHeight - 1);
            ctx.lineTo(cellX + cellWidth, cellY + cellHeight - 1);
            ctx.stroke();
          }
          if (fmt.borderLeft) {
            ctx.strokeStyle = fmt.borderLeft;
            ctx.beginPath();
            ctx.moveTo(cellX + 1, cellY);
            ctx.lineTo(cellX + 1, cellY + cellHeight);
            ctx.stroke();
          }
          if (fmt.borderRight) {
            ctx.strokeStyle = fmt.borderRight;
            ctx.beginPath();
            ctx.moveTo(cellX + cellWidth - 1, cellY);
            ctx.lineTo(cellX + cellWidth - 1, cellY + cellHeight);
            ctx.stroke();
          }
        }

        // Cell value
        if (cell) {
          const rawValue =
            cell.formula && cell.computedValue !== undefined
              ? cell.computedValue
              : cell.value;
          const displayValue = formulaEngine.formatValue(
            rawValue,
            displayFormat(cell, row, col),
          );
          const isError = formulaEngine.isErrorValue(rawValue);

          if (displayValue) {
            // Error values shown in red
            ctx.fillStyle = isError
              ? themeColors.accentError
              : cell.format?.textColor || themeColors.textPrimary;

            let fontStyle = "";
            if (cell.format?.bold) fontStyle += "bold ";
            if (cell.format?.italic) fontStyle += "italic ";
            const fontSize = cell.format?.fontSize || DEFAULT_FONT_SIZE;
            const fontFamily = cell.format?.fontFamily || DEFAULT_FONT_FAMILY;
            ctx.font = `${fontStyle}${fontSize}px ${fontFamily}`;

            ctx.textAlign =
              (cell.format?.horizontalAlign as CanvasTextAlign) || "left";

            const alignX =
              cell.format?.horizontalAlign === "center"
                ? cellX + cellWidth / 2
                : cell.format?.horizontalAlign === "right"
                  ? cellX + cellWidth - 4
                  : cellX + 4;

            // Vertical alignment
            const verticalAlign = cell.format?.verticalAlign || "middle";
            let alignY: number;
            if (verticalAlign === "top") {
              ctx.textBaseline = "top";
              alignY = cellY + 4;
            } else if (verticalAlign === "bottom") {
              ctx.textBaseline = "bottom";
              alignY = cellY + cellHeight - 4;
            } else {
              ctx.textBaseline = "middle";
              alignY = cellY + cellHeight / 2;
            }

            // Clip text to cell
            ctx.save();
            ctx.beginPath();
            ctx.rect(cellX, cellY, cellWidth, cellHeight);
            ctx.clip();
            ctx.fillText(displayValue, alignX, alignY);
            ctx.restore();

            // Reset font and baseline
            ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
          }
        }
      }
    }

    // Get selection bounds for header highlighting
    const selRange = selection.getEffectiveRange();
    const selMinRow = selRange
      ? Math.min(selRange.start.row, selRange.end.row)
      : -1;
    const selMaxRow = selRange
      ? Math.max(selRange.start.row, selRange.end.row)
      : -1;
    const selMinCol = selRange
      ? Math.min(selRange.start.col, selRange.end.col)
      : -1;
    const selMaxCol = selRange
      ? Math.max(selRange.start.col, selRange.end.col)
      : -1;

    // Draw row headers
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(0, HEADER_HEIGHT, HEADER_WIDTH, height - HEADER_HEIGHT);
    ctx.textAlign = "center";

    for (let row = startRow; row <= endRow; row++) {
      const rowY = getRowY(row) - scrollY;
      const rowHeight = store.getRowHeight(row);
      const isRowSelected = row >= selMinRow && row <= selMaxRow;

      // Highlight header if row is selected
      if (isRowSelected) {
        ctx.fillStyle = themeColors.accentSecondary;
        ctx.fillRect(0, rowY, HEADER_WIDTH, rowHeight);
      } else {
        ctx.fillStyle = themeColors.gridHeaderBg;
        ctx.fillRect(0, rowY, HEADER_WIDTH, rowHeight);
      }

      ctx.strokeStyle = themeColors.gridLine;
      ctx.strokeRect(0.5, rowY + 0.5, HEADER_WIDTH, rowHeight);

      ctx.fillStyle = isRowSelected
        ? themeColors.accentPrimary
        : themeColors.gridHeaderText;
      ctx.font = isRowSelected
        ? `600 ${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`
        : `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
      ctx.fillText(String(row + 1), HEADER_WIDTH / 2, rowY + rowHeight / 2);
    }

    // Draw column headers
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(HEADER_WIDTH, 0, width - HEADER_WIDTH, HEADER_HEIGHT);

    for (let col = startCol; col <= endCol; col++) {
      const colX = getColX(col) - scrollX;
      const colWidth = store.getColumnWidth(col);
      const isColSelected = col >= selMinCol && col <= selMaxCol;

      // Highlight header if column is selected
      if (isColSelected) {
        ctx.fillStyle = themeColors.accentSecondary;
        ctx.fillRect(colX, 0, colWidth, HEADER_HEIGHT);
      } else {
        ctx.fillStyle = themeColors.gridHeaderBg;
        ctx.fillRect(colX, 0, colWidth, HEADER_HEIGHT);
      }

      ctx.strokeStyle = themeColors.gridLine;
      ctx.strokeRect(colX + 0.5, 0.5, colWidth, HEADER_HEIGHT);

      ctx.fillStyle = isColSelected
        ? themeColors.accentPrimary
        : themeColors.gridHeaderText;
      ctx.font = isColSelected
        ? `600 ${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`
        : `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
      ctx.fillText(colToLetter(col), colX + colWidth / 2, HEADER_HEIGHT / 2);
    }

    // Reset font
    ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;

    // Draw header corner
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(0, 0, HEADER_WIDTH, HEADER_HEIGHT);
    ctx.strokeStyle = themeColors.gridLine;
    ctx.strokeRect(0.5, 0.5, HEADER_WIDTH, HEADER_HEIGHT);

    // Draw active cell with white background (to stand out from selection)
    const activeCellX = getColX(activeCell.col) - scrollX;
    const activeCellY = getRowY(activeCell.row) - scrollY;
    const activeCellWidth = store.getColumnWidth(activeCell.col);
    const activeCellHeight = store.getRowHeight(activeCell.row);

    // Background for active cell if it doesn't have a custom background
    const activeCellData = store.getCell(activeCell.row, activeCell.col);
    if (!activeCellData?.format?.backgroundColor) {
      ctx.fillStyle = themeColors.bgPrimary;
      ctx.fillRect(activeCellX, activeCellY, activeCellWidth, activeCellHeight);
    }

    // Redraw active cell content
    if (activeCellData) {
      const activeRawValue =
        activeCellData.formula && activeCellData.computedValue !== undefined
          ? activeCellData.computedValue
          : activeCellData.value;
      const displayValue = formulaEngine.formatValue(
        activeRawValue,
        displayFormat(activeCellData, activeCell.row, activeCell.col),
      );
      const isActiveError = formulaEngine.isErrorValue(activeRawValue);

      if (displayValue) {
        ctx.fillStyle = isActiveError
          ? themeColors.accentError
          : activeCellData.format?.textColor || themeColors.textPrimary;
        let fontStyle = "";
        if (activeCellData.format?.bold) fontStyle += "bold ";
        if (activeCellData.format?.italic) fontStyle += "italic ";
        const fontSize = activeCellData.format?.fontSize || DEFAULT_FONT_SIZE;
        const fontFamily =
          activeCellData.format?.fontFamily || DEFAULT_FONT_FAMILY;
        ctx.font = `${fontStyle}${fontSize}px ${fontFamily}`;
        ctx.textAlign =
          (activeCellData.format?.horizontalAlign as CanvasTextAlign) || "left";
        const alignX =
          activeCellData.format?.horizontalAlign === "center"
            ? activeCellX + activeCellWidth / 2
            : activeCellData.format?.horizontalAlign === "right"
              ? activeCellX + activeCellWidth - 4
              : activeCellX + 4;

        // Vertical alignment
        const verticalAlign = activeCellData.format?.verticalAlign || "middle";
        let alignY: number;
        if (verticalAlign === "top") {
          ctx.textBaseline = "top";
          alignY = activeCellY + 4;
        } else if (verticalAlign === "bottom") {
          ctx.textBaseline = "bottom";
          alignY = activeCellY + activeCellHeight - 4;
        } else {
          ctx.textBaseline = "middle";
          alignY = activeCellY + activeCellHeight / 2;
        }

        ctx.save();
        ctx.beginPath();
        ctx.rect(activeCellX, activeCellY, activeCellWidth, activeCellHeight);
        ctx.clip();
        ctx.fillText(displayValue, alignX, alignY);
        ctx.restore();
        ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
      }
    }

    // Draw selection border (outer)
    if (selectionRange) {
      const minRow = Math.min(selectionRange.start.row, selectionRange.end.row);
      const maxRow = Math.max(selectionRange.start.row, selectionRange.end.row);
      const minCol = Math.min(selectionRange.start.col, selectionRange.end.col);
      const maxCol = Math.max(selectionRange.start.col, selectionRange.end.col);

      const selX = getColX(minCol) - scrollX;
      const selY = getRowY(minRow) - scrollY;
      let selWidth = 0;
      let selHeight = 0;

      for (let c = minCol; c <= maxCol; c++) {
        selWidth += store.getColumnWidth(c);
      }
      for (let r = minRow; r <= maxRow; r++) {
        selHeight += store.getRowHeight(r);
      }

      // Selection border
      ctx.strokeStyle = themeColors.accentPrimary;
      ctx.lineWidth = 2;
      ctx.strokeRect(selX + 1, selY + 1, selWidth - 2, selHeight - 2);

      // Fill handle (small blue square at bottom-right)
      const handleSize = 8;
      ctx.fillStyle = themeColors.accentPrimary;
      ctx.fillRect(
        selX + selWidth - handleSize / 2 - 1,
        selY + selHeight - handleSize / 2 - 1,
        handleSize,
        handleSize,
      );
      // Border on fill handle
      ctx.strokeStyle = themeColors.bgPrimary;
      ctx.lineWidth = 1;
      ctx.strokeRect(
        selX + selWidth - handleSize / 2 - 1,
        selY + selHeight - handleSize / 2 - 1,
        handleSize,
        handleSize,
      );
    }

    // Draw active cell border (thicker, on top)
    ctx.strokeStyle = themeColors.accentPrimary;
    ctx.lineWidth = 3;
    ctx.strokeRect(
      activeCellX + 0.5,
      activeCellY + 0.5,
      activeCellWidth - 1,
      activeCellHeight - 1,
    );

    // Copy/cut marquee ("marching ants")
    const marker = clipboard.getMarker();
    if (marker) {
      strokeRangeDashed(ctx, marker.range, themeColors.accentPrimary);
    }

    // Fill handle drag preview
    if (fillPreview && fillDragRef.current) {
      strokeRangeDashed(
        ctx,
        unionRange(fillDragRef.current.source, fillPreview),
        themeColors.gridHeaderText,
      );
    }

    // Draw formula reference highlights (colored borders for referenced cells)
    for (const ref of formulaRefs) {
      const { range, color } = ref;
      const refX = getColX(range.start.col) - scrollX;
      const refY = getRowY(range.start.row) - scrollY;
      let refWidth = 0;
      let refHeight = 0;

      for (let c = range.start.col; c <= range.end.col; c++) {
        refWidth += store.getColumnWidth(c);
      }
      for (let r = range.start.row; r <= range.end.row; r++) {
        refHeight += store.getRowHeight(r);
      }

      // Draw colored fill (semi-transparent)
      ctx.fillStyle = color + "30"; // 30 = ~19% opacity
      ctx.fillRect(refX, refY, refWidth, refHeight);

      // Draw colored border (thicker, more prominent)
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      ctx.strokeRect(refX + 1.5, refY + 1.5, refWidth - 3, refHeight - 3);

      // Draw corner handles for each reference (Google Sheets style)
      const handleSize = 6;
      ctx.fillStyle = color;
      // Bottom-right corner handle
      ctx.fillRect(
        refX + refWidth - handleSize,
        refY + refHeight - handleSize,
        handleSize,
        handleSize,
      );
    }

    // Draw formula selecting range (live preview while dragging)
    if (formulaSelectingRange) {
      const { startRow, startCol, endRow, endCol } = formulaSelectingRange;
      const minRow = Math.min(startRow, endRow);
      const maxRow = Math.max(startRow, endRow);
      const minCol = Math.min(startCol, endCol);
      const maxCol = Math.max(startCol, endCol);

      const rangeX = getColX(minCol) - scrollX;
      const rangeY = getRowY(minRow) - scrollY;
      let rangeWidth = 0;
      let rangeHeight = 0;

      for (let c = minCol; c <= maxCol; c++) {
        rangeWidth += store.getColumnWidth(c);
      }
      for (let r = minRow; r <= maxRow; r++) {
        rangeHeight += store.getRowHeight(r);
      }

      // Draw dashed border for live selection
      ctx.strokeStyle = themeColors.accentPrimary;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(rangeX + 1, rangeY + 1, rangeWidth - 2, rangeHeight - 2);
      ctx.setLineDash([]);

      // Semi-transparent fill
      ctx.fillStyle = themeColors.selectionBg;
      ctx.fillRect(rangeX, rangeY, rangeWidth, rangeHeight);
    }

    // Draw formula mode indicator
    if (isEditingFormula) {
      ctx.fillStyle = themeColors.selectionBg;
      ctx.fillRect(0, 0, HEADER_WIDTH, height);
      ctx.fillRect(0, 0, width, HEADER_HEIGHT);
    }
  }, [
    dimensions,
    scrollX,
    scrollY,
    getColX,
    getRowY,
    version,
    formulaRefs,
    formulaSelectingRange,
    isEditingFormula,
    themeColors,
    fillPreview,
    strokeRangeDashed,
  ]);

  // Redraw on any change
  useEffect(() => {
    draw();
  }, [draw]);

  // Compute the fill target range for the current pointer cell
  const computeFillTarget = useCallback(
    (cell: {
      row: number;
      col: number;
    }): { target: CellRange | null; direction: FillDirection | null } => {
      const drag = fillDragRef.current;
      if (!drag) return { target: null, direction: null };
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(drag.source);

      const down = cell.row - maxRow;
      const up = minRow - cell.row;
      const right = cell.col - maxCol;
      const left = minCol - cell.col;
      const vertical = Math.max(down, up);
      const horizontal = Math.max(right, left);

      if (vertical <= 0 && horizontal <= 0)
        return { target: null, direction: null };

      if (vertical >= horizontal) {
        if (down > 0) {
          return {
            target: {
              start: { row: maxRow + 1, col: minCol },
              end: { row: cell.row, col: maxCol },
            },
            direction: "down",
          };
        }
        return {
          target: {
            start: { row: cell.row, col: minCol },
            end: { row: minRow - 1, col: maxCol },
          },
          direction: "up",
        };
      }
      if (right > 0) {
        return {
          target: {
            start: { row: minRow, col: maxCol + 1 },
            end: { row: maxRow, col: cell.col },
          },
          direction: "right",
        };
      }
      return {
        target: {
          start: { row: minRow, col: cell.col },
          end: { row: maxRow, col: minCol - 1 },
        },
        direction: "left",
      };
    },
    [],
  );

  // Window-level listeners while dragging the fill handle (drag can leave the canvas)
  useEffect(() => {
    if (!isFillDragging) return;

    const handleMove = (e: MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const cell = getCellAtPosition(
        e.clientX - rect.left,
        e.clientY - rect.top,
      );
      if (!cell) return;
      const { target, direction } = computeFillTarget(cell);
      if (fillDragRef.current) {
        fillDragRef.current.target = target;
        fillDragRef.current.direction = direction;
      }
      setFillPreview(target);
    };

    const handleUp = () => {
      const drag = fillDragRef.current;
      if (drag?.target && drag.direction) {
        fillRange(drag.source, drag.target, drag.direction);
        selection.setSelection(unionRange(drag.source, drag.target));
      }
      fillDragRef.current = null;
      setIsFillDragging(false);
      setFillPreview(null);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [isFillDragging, getCellAtPosition, computeFillTarget]);

  // Mouse handlers
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Check for column resize
      const colResize = getColResizeHandle(x, y);
      if (colResize !== null) {
        setResizing({
          type: "col",
          index: colResize,
          startPos: e.clientX,
          startSize: store.getColumnWidth(colResize),
        });
        return;
      }

      // Check for row resize
      const rowResize = getRowResizeHandle(x, y);
      if (rowResize !== null) {
        setResizing({
          type: "row",
          index: rowResize,
          startPos: e.clientY,
          startSize: store.getRowHeight(rowResize),
        });
        return;
      }

      // Header clicks select whole rows/columns
      if (!isEditingFormula) {
        if (x <= HEADER_WIDTH && y <= HEADER_HEIGHT) {
          selection.selectAll();
          return;
        }
        if (y <= HEADER_HEIGHT && x > HEADER_WIDTH) {
          const col = getColAtX(x);
          selection.selectColumn(col);
          headerDragRef.current = { type: "col", anchor: col };
          return;
        }
        if (x <= HEADER_WIDTH && y > HEADER_HEIGHT) {
          const row = getRowAtY(y);
          selection.selectRow(row);
          headerDragRef.current = { type: "row", anchor: row };
          return;
        }

        // Fill handle drag start
        if (isOnFillHandle(x, y)) {
          const range = selection.getEffectiveRange();
          fillDragRef.current = {
            source: {
              start: { ...range.start },
              end: { ...range.end },
            },
            target: null,
            direction: null,
          };
          setIsFillDragging(true);
          return;
        }
      }

      const cell = getCellAtPosition(x, y);

      if (cell) {
        // If editing a formula, start range selection for cell reference
        if (isEditingFormula) {
          e.preventDefault(); // Prevent focus loss from editor
          if (onCellClick?.(cell.row, cell.col, e.shiftKey)) {
            setFormulaRangeStart(cell);
            setIsSelectingFormulaRange(true);
            return;
          }
        }

        if (e.shiftKey) {
          selection.extendSelection(cell.row, cell.col);
        } else {
          selection.startSelection(cell.row, cell.col);
        }
        canvasRef.current?.focus();
      }
    },
    [
      getCellAtPosition,
      getColResizeHandle,
      getRowResizeHandle,
      getColAtX,
      getRowAtY,
      isOnFillHandle,
      isEditingFormula,
      onCellClick,
    ],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Handle resizing
      if (resizing) {
        if (resizing.type === "col") {
          const delta = e.clientX - resizing.startPos;
          store.setColumnWidth(
            resizing.index,
            Math.max(30, resizing.startSize + delta),
          );
        } else {
          const delta = e.clientY - resizing.startPos;
          store.setRowHeight(
            resizing.index,
            Math.max(16, resizing.startSize + delta),
          );
        }
        return;
      }

      // Header drag-select
      if (headerDragRef.current) {
        if (headerDragRef.current.type === "col") {
          const col = getColAtX(x);
          selection.setSelection({
            start: { row: 0, col: Math.min(headerDragRef.current.anchor, col) },
            end: {
              row: 9999,
              col: Math.max(headerDragRef.current.anchor, col),
            },
          });
        } else {
          const row = getRowAtY(y);
          selection.setSelection({
            start: { row: Math.min(headerDragRef.current.anchor, row), col: 0 },
            end: { row: Math.max(headerDragRef.current.anchor, row), col: 999 },
          });
        }
        return;
      }

      // Update cursor
      const colResize = getColResizeHandle(x, y);
      const rowResize = getRowResizeHandle(x, y);
      if (colResize !== null) {
        setCursor("col-resize");
      } else if (rowResize !== null) {
        setCursor("row-resize");
      } else if (!isEditingFormula && isOnFillHandle(x, y)) {
        setCursor("crosshair");
      } else if (isEditingFormula) {
        setCursor("cell");
      } else {
        setCursor("default");
      }

      // Handle formula range selection (dragging to select range like A1:B5)
      if (isSelectingFormulaRange && formulaRangeStart && onRangeSelect) {
        const cell = getCellAtPosition(x, y);
        if (cell) {
          onRangeSelect(
            formulaRangeStart.row,
            formulaRangeStart.col,
            cell.row,
            cell.col,
          );
        }
        return;
      }

      // Handle selection
      if (!selection.isSelectingNow()) return;
      const cell = getCellAtPosition(x, y);
      if (cell) {
        selection.extendSelection(cell.row, cell.col);
      }
    },
    [
      getCellAtPosition,
      getColResizeHandle,
      getRowResizeHandle,
      getColAtX,
      getRowAtY,
      isOnFillHandle,
      resizing,
      isEditingFormula,
      isSelectingFormulaRange,
      formulaRangeStart,
      onRangeSelect,
    ],
  );

  const handleMouseUp = useCallback(() => {
    if (resizing) {
      setResizing(null);
      return;
    }
    if (headerDragRef.current) {
      headerDragRef.current = null;
      return;
    }
    // End formula range selection
    if (isSelectingFormulaRange) {
      setIsSelectingFormulaRange(false);
      setFormulaRangeStart(null);
      if (onRangeSelectEnd) {
        onRangeSelectEnd();
      }
      return;
    }
    selection.endSelection();
  }, [resizing, isSelectingFormulaRange, onRangeSelectEnd]);

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Double-click on a column resize handle auto-fits the column
      const colResize = getColResizeHandle(x, y);
      if (colResize !== null) {
        autofitColumn(colResize);
        return;
      }
      const rowResize = getRowResizeHandle(x, y);
      if (rowResize !== null) {
        store.setRowHeight(rowResize, DEFAULT_ROW_HEIGHT);
        return;
      }

      const cell = getCellAtPosition(x, y);

      if (cell) {
        onCellEdit(cell.row, cell.col);
      }
    },
    [
      getCellAtPosition,
      getColResizeHandle,
      getRowResizeHandle,
      autofitColumn,
      onCellEdit,
    ],
  );

  // Wheel handler for scrolling (using native listener to avoid passive event warning)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      setScrollX((prev) => Math.max(0, prev + e.deltaX));
      setScrollY((prev) => Math.max(0, prev + e.deltaY));
    };

    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, []);

  // Clipboard actions shared by keyboard shortcuts and the context menu
  const doCopy = useCallback((mode: "copy" | "cut") => {
    const tsv = clipboard.copy(mode);
    navigator.clipboard?.writeText(tsv).catch(() => {
      // System clipboard unavailable; the internal clipboard still works
    });
  }, []);

  const doPaste = useCallback(() => {
    if (navigator.clipboard?.readText) {
      navigator.clipboard
        .readText()
        .then((text) => clipboard.paste(text))
        .catch(() => clipboard.paste(null));
    } else {
      clipboard.paste(null);
    }
  }, []);

  // Global keyboard handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if we're in an input/textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const activeCell = selection.getActiveCell();

      // Arrow navigation, with Ctrl/Cmd jumping to the edge of data blocks
      const arrows: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      if (arrows[e.key]) {
        e.preventDefault();
        const [dr, dc] = arrows[e.key];
        if (mod) {
          const bounds = getDataBounds();
          const range = selection.getEffectiveRange();
          const origin = e.shiftKey ? range.end : activeCell;
          let targetRow = origin.row;
          let targetCol = origin.col;
          if (dr !== 0) {
            targetRow = findJumpTarget(
              origin.row,
              dr as 1 | -1,
              (r) => cellHasContent(r, origin.col),
              Math.max(bounds.maxRow, origin.row),
            );
          }
          if (dc !== 0) {
            targetCol = findJumpTarget(
              origin.col,
              dc as 1 | -1,
              (c) => cellHasContent(origin.row, c),
              Math.max(bounds.maxCol, origin.col),
            );
          }
          if (e.shiftKey) {
            selection.extendSelection(targetRow, targetCol);
          } else {
            selection.setActiveCell(targetRow, targetCol);
          }
        } else {
          selection.moveActiveCell(dr, dc, e.shiftKey);
        }
        return;
      }

      switch (e.key) {
        case "Tab":
          // Part of a Tab run, so a later Enter returns to the starting column
          selection.commitMove(0, e.shiftKey ? -1 : 1);
          e.preventDefault();
          break;
        case "Enter":
          if (e.altKey) return;
          onCellEdit(activeCell.row, activeCell.col);
          e.preventDefault();
          break;
        case "Home":
          if (mod) {
            selection.setActiveCell(0, 0);
          } else {
            selection.setActiveCell(activeCell.row, 0);
          }
          e.preventDefault();
          break;
        case "End": {
          const bounds = getDataBounds();
          if (mod) {
            selection.setActiveCell(bounds.maxRow, bounds.maxCol);
          } else {
            selection.setActiveCell(activeCell.row, bounds.maxCol);
          }
          e.preventDefault();
          break;
        }
        case "PageDown":
        case "PageUp": {
          const { height } = dimensionsRef.current;
          const page = Math.max(
            1,
            Math.floor((height - HEADER_HEIGHT) / DEFAULT_ROW_HEIGHT) - 1,
          );
          selection.moveActiveCell(
            e.key === "PageDown" ? page : -page,
            0,
            e.shiftKey,
          );
          e.preventDefault();
          break;
        }
        case "Delete":
        case "Backspace":
          if (!e.metaKey && !e.ctrlKey) {
            clearRangeContents(selection.getEffectiveRange());
            e.preventDefault();
          }
          break;
        case "Escape":
          clipboard.clearMarker();
          break;
        case "F2":
          onCellEdit(activeCell.row, activeCell.col);
          e.preventDefault();
          break;
        default:
          if (mod && !e.altKey) {
            const key = e.key.toLowerCase();
            if (key === "a") {
              const bounds = getDataBounds();
              selection.selectAll(bounds.maxRow, bounds.maxCol);
              e.preventDefault();
            } else if (key === "c") {
              doCopy("copy");
              e.preventDefault();
            } else if (key === "x") {
              doCopy("cut");
              e.preventDefault();
            } else if (key === "v") {
              doPaste();
              e.preventDefault();
            } else if (key === "d") {
              fillDown(selection.getEffectiveRange());
              e.preventDefault();
            } else if (key === "r") {
              fillRight(selection.getEffectiveRange());
              e.preventDefault();
            }
            return;
          }
          // Start editing on any printable character, replacing the old value
          // (the character itself seeds the editor, so it is never lost)
          if (e.key.length === 1 && !mod && !e.altKey) {
            e.preventDefault();
            onCellEdit(activeCell.row, activeCell.col, e.key);
          }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onCellEdit, doCopy, doPaste]);

  // Context menu handler
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const cell = getCellAtPosition(x, y);

      if (cell) {
        // Select the cell if not already selected
        if (!selection.isCellSelected(cell.row, cell.col)) {
          selection.setActiveCell(cell.row, cell.col);
        }
        setContextMenu({
          position: { x: e.clientX, y: e.clientY },
          row: cell.row,
          col: cell.col,
        });
      }
    },
    [getCellAtPosition],
  );

  // Context menu actions
  const handleInsertRowAbove = useCallback(() => {
    if (contextMenu) {
      store.insertRow(contextMenu.row);
    }
  }, [contextMenu]);

  const handleInsertRowBelow = useCallback(() => {
    if (contextMenu) {
      store.insertRow(contextMenu.row + 1);
    }
  }, [contextMenu]);

  const handleDeleteRow = useCallback(() => {
    if (contextMenu) {
      store.deleteRow(contextMenu.row);
    }
  }, [contextMenu]);

  const handleInsertColumnLeft = useCallback(() => {
    if (contextMenu) {
      store.insertColumn(contextMenu.col);
    }
  }, [contextMenu]);

  const handleInsertColumnRight = useCallback(() => {
    if (contextMenu) {
      store.insertColumn(contextMenu.col + 1);
    }
  }, [contextMenu]);

  const handleDeleteColumn = useCallback(() => {
    if (contextMenu) {
      store.deleteColumn(contextMenu.col);
    }
  }, [contextMenu]);

  const handleClearContents = useCallback(() => {
    clearRangeContents(selection.getEffectiveRange());
  }, []);

  return (
    <div
      ref={containerRef}
      className="canvas-grid-container"
      style={{ width: "100%", height: "100%" }}
    >
      <canvas
        ref={canvasRef}
        className="canvas-grid"
        style={{
          width: dimensions.width,
          height: dimensions.height,
          cursor,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />
      {contextMenu && (
        <ContextMenu
          position={contextMenu.position}
          row={contextMenu.row}
          col={contextMenu.col}
          onClose={() => setContextMenu(null)}
          onCut={() => doCopy("cut")}
          onCopy={() => doCopy("copy")}
          onPaste={doPaste}
          onInsertRowAbove={handleInsertRowAbove}
          onInsertRowBelow={handleInsertRowBelow}
          onDeleteRow={handleDeleteRow}
          onInsertColumnLeft={handleInsertColumnLeft}
          onInsertColumnRight={handleInsertColumnRight}
          onDeleteColumn={handleDeleteColumn}
          onClearContents={handleClearContents}
        />
      )}
    </div>
  );
}
