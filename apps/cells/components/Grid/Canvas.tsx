import React, { useRef, useEffect, useCallback, useState } from "react";
import { store } from "../../engine/store";
import { selection } from "../../engine/selection";
import { presence } from "../../live/presence";
import { formulaEngine } from "../../engine/formulas";
import { cellAlign } from "../../engine/align";
import { clipboard, type PasteSpecial } from "../../engine/clipboard";
import { formatPainter } from "../../engine/formatPainter";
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
  deleteColumns,
  deleteRows,
  hasHidden,
  hide,
  insertColumns,
  insertRows,
  unhide,
} from "../../engine/structureOps";
import { hiddenRuns } from "../../engine/structure";
import {
  type Cell,
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_FAMILY,
  DEFAULT_ROW_HEIGHT,
  cellKey,
  colToLetter,
  FormulaReference,
  CellRange,
  SheetFilter,
} from "../../engine/types";
import {
  boundaryAt,
  freezeCountAt,
  frozenEdge,
  indexAt,
  screenSpan,
  screenStart,
  scrollToReveal,
  visibleScrollRange,
  type Axis,
} from "../../engine/viewport";
import { isColumnFiltered } from "../../engine/sortFilter";
import {
  createFilter,
  freeze,
  removeFilter,
  sortSheet,
  sortTargetRange,
} from "../../engine/dataOps";
import {
  HEADER_HEIGHT,
  HEADER_WIDTH,
  MAX_COLS,
  MAX_ROWS,
  colAxis,
  rowAxis,
} from "./layout";
import { FilterMenu } from "../FilterMenu";
import { themeStore } from "@desk/platform/theme/themeStore";
import { localeStore } from "../../engine/localeStore";
import { ContextMenu, ContextMenuPosition } from "../ContextMenu";
import { findPanel } from "../../engine/findOps";
import { overlaps, wrapLines } from "../../engine/merges";
import { wrapLineHeight } from "../../engine/wrapText";
import { isBlankCell, textOverflow } from "../../engine/overflow";
import { activeSheetFormatter } from "../../engine/conditionalFormatOps";
import { barWidth } from "../../engine/conditionalFormat";
import { activeSheetValidator, validationAt } from "../../engine/validationOps";
import { isListCriteria } from "../../engine/validation";
import { ValidationMenu } from "../ValidationMenu";
import { borderLine, borderPen, type BorderLine } from "../../engine/borders";

/**
 * One cell border along the grid line at (x, y): across when horizontal,
 * else down, `length` pixels long. A line wider than 1px is centred on the
 * grid line; a double one is two 1px lines either side of it.
 */
function drawBorder(
  ctx: CanvasRenderingContext2D,
  line: BorderLine,
  x: number,
  y: number,
  length: number,
  horizontal: boolean,
) {
  const pen = borderPen(line.style);
  ctx.strokeStyle = line.color;
  ctx.setLineDash(pen.dash);
  const stroke = (offset: number, width: number) => {
    ctx.lineWidth = width;
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(x, y + offset);
      ctx.lineTo(x + length, y + offset);
    } else {
      ctx.moveTo(x + offset, y);
      ctx.lineTo(x + offset, y + length);
    }
    ctx.stroke();
  };
  if (pen.double) {
    stroke(-0.5, 1);
    stroke(1.5, 1);
  } else stroke(pen.width % 2 ? 0.5 : 0, pen.width);
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
}
import { NoteBubble, NoteEditorPopup } from "../CellNote";
import {
  clearNotesIn,
  getNote,
  hasNotesIn,
  noteEditor,
} from "../../engine/noteOps";
import { LINK_COLOR } from "../../engine/links";
import { splitFill, withoutFill } from "../../engine/excelNumberFormat";
import {
  hasLinksIn,
  linkAt,
  openLink,
  removeLinks,
} from "../../engine/linkOps";
import { LinkChip, LinkDialog, linkDialog } from "../CellLink";
import { PrintDialog, printDialog } from "../PrintDialog";
import "./Canvas.css";

// The number format to display a cell with: its own, or for a formula whose
// result is a date (TODAY(), DATE()...), that date kind
/** The format painter's paintbrush pointer (Lucide's brush, outlined in white). */
const BRUSH_PATHS =
  "<path d='m14.622 17.897-10.68-2.913'/><path d='M18.376 2.622a1 1 0 1 1 3.002 3.002L17.36 9.643a.5.5 0 0 0 0 .707l.944.944a2.41 2.41 0 0 1 0 3.408l-.944.944a.5.5 0 0 1-.707 0L8.354 7.348a.5.5 0 0 1 0-.707l.944-.944a2.41 2.41 0 0 1 3.408 0l.944.944a.5.5 0 0 0 .707 0z'/><path d='M9 8c-1.804 2.71-3.97 3.46-6.583 3.948a.507.507 0 0 0-.302.819l7.32 8.883a1 1 0 0 0 1.185.204C12.735 20.405 16 16.792 16 15'/>";
const PAINT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'><g stroke='white' stroke-width='4'>${BRUSH_PATHS}</g><g stroke='black' stroke-width='1.8'>${BRUSH_PATHS}</g></svg>`,
)}") 3 19, cell`;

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

function isFilterHeader(
  filter: SheetFilter,
  row: number,
  col: number,
): boolean {
  const { start, end } = filter.range;
  return row === start.row && col >= start.col && col <= end.col;
}

// Keys and pastes aimed at a text field or a dialog are not for the grid
function isTextEntryTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable) ||
    (target instanceof Element && target.closest("[role=dialog]") !== null)
  );
}

// The system clipboard through the async API: text and, where the browser
// allows it, HTML. Nulls when it cannot be read (permission denied), which
// makes the paste use the internal clipboard.
async function readSystemClipboard(): Promise<{
  text: string | null;
  html: string | null;
}> {
  const api = navigator.clipboard;
  if (api?.read) {
    try {
      const items = await api.read();
      let text: string | null = null;
      let html: string | null = null;
      for (const item of items) {
        if (text === null && item.types.includes("text/plain")) {
          text = await (await item.getType("text/plain")).text();
        }
        if (html === null && item.types.includes("text/html")) {
          html = await (await item.getType("text/html")).text();
        }
      }
      if (text !== null || html !== null) return { text: text ?? "", html };
    } catch {
      // Fall through to readText (some browsers only allow that)
    }
  }
  if (api?.readText) {
    try {
      return { text: await api.readText(), html: null };
    } catch {
      // Permission denied
    }
  }
  return { text: null, html: null };
}

function selectionIsRange(range: CellRange): boolean {
  return range.start.row !== range.end.row || range.start.col !== range.end.col;
}

// Filter button drawn at the right of each header cell of a filter range
const FILTER_BUTTON = 16;
/** Width of the dropdown arrow at the right of a list cell */
const VALIDATION_BUTTON = 18;
// How close (px) the pointer must be to grab the freeze bar
const FREEZE_GRAB = 4;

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
    freezeBar: getCSSVar("--grid-freeze-bar") || "#c4c7cc",
    gridHeaderBg: getCSSVar("--grid-header-bg") || "#f8f9fa",
    gridHeaderText: getCSSVar("--grid-header-text") || "#5f6368",
    textPrimary: getCSSVar("--text-primary") || "#202124",
    accentPrimary: getCSSVar("--accent-primary") || "#1a73e8",
    accentSecondary: getCSSVar("--accent-secondary") || "#e8f0fe",
    accentError: getCSSVar("--accent-error") || "#ea4335",
    selectionBg:
      getCSSVar("--grid-cell-selected") || "rgba(26, 115, 232, 0.15)",
    findMatch: getCSSVar("--grid-find-match") || "rgba(52, 168, 83, 0.28)",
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

  // Dragging the freeze bar: which one and where it is (canvas px)
  const [freezeDrag, setFreezeDrag] = useState<{
    axis: "row" | "col";
    pos: number;
  } | null>(null);

  // Open filter dropdown: its column and where to anchor it (canvas px)
  const [filterMenu, setFilterMenu] = useState<{
    col: number;
    x: number;
    y: number;
  } | null>(null);

  // A filter dropdown belongs to the tab it was opened on
  const activeSheetId = store.getActiveSheet().id;
  useEffect(() => setFilterMenu(null), [activeSheetId]);

  // Open data validation dropdown: its cell and where to anchor it
  const [validationMenu, setValidationMenu] = useState<{
    row: number;
    col: number;
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => setValidationMenu(null), [activeSheetId]);

  // Cell notes: the one shown while pointing at its cell, and the one open
  // for editing (Shift+F2, right-click > Insert note)
  const [hoverNote, setHoverNote] = useState<{
    row: number;
    col: number;
  } | null>(null);
  const [editingNote, setEditingNote] = useState(noteEditor.cell);
  useEffect(
    () => noteEditor.subscribe(() => setEditingNote(noteEditor.cell)),
    [],
  );
  useEffect(() => {
    setHoverNote(null);
    noteEditor.close();
  }, [activeSheetId]);

  // Insert > Link: the dialog, and the selected cell's link under it
  const [linkDialogCell, setLinkDialogCell] = useState(linkDialog.cell);
  useEffect(
    () => linkDialog.subscribe(() => setLinkDialogCell(linkDialog.cell)),
    [],
  );
  // File > Print (Ctrl+P)
  const [printOpen, setPrintOpen] = useState(printDialog.open);
  useEffect(
    () => printDialog.subscribe(() => setPrintOpen(printDialog.open)),
    [],
  );
  // The grid takes keys from the window, so it "has focus" unless a text
  // field (the cell editor, the formula bar, a dialog) does
  const typingElsewhere = () => {
    const el = document.activeElement as HTMLElement | null;
    return !!el?.closest("input, textarea, select, [contenteditable='true']");
  };
  const [canvasFocused, setCanvasFocused] = useState(true);
  useEffect(() => {
    const update = () => setCanvasFocused(!typingElsewhere());
    // After a blur, focus has moved on (or gone back to the page)
    const later = () => setTimeout(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
    };
  }, []);
  const [, setLinkTick] = useState(0);
  useEffect(() => {
    const bump = () => setLinkTick((t) => t + 1);
    const unsubSelection = selection.subscribe(bump);
    const unsubStore = store.subscribe(bump);
    return () => {
      unsubSelection();
      unsubStore();
    };
  }, []);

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
    const unsubPainter = formatPainter.subscribe(() =>
      setVersion((v) => v + 1),
    );
    const unsubFind = findPanel.subscribe(() => setVersion((v) => v + 1));
    const unsubPresence = presence.subscribe(() => setVersion((v) => v + 1));
    return () => {
      unsubPainter();
      unsubPresence();
      unsubFind();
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

  // Screen position of a column / row edge (frozen ones don't scroll)
  const screenX = useCallback(
    (col: number): number => screenStart(colAxis(scrollX), col),
    [scrollX],
  );
  const screenY = useCallback(
    (row: number): number => screenStart(rowAxis(scrollY), row),
    [scrollY],
  );

  // Visible screen rectangle of a range, clipped at the frozen panes
  const rangeRect = useCallback(
    (range: CellRange) => {
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
      const xs = screenSpan(colAxis(scrollX), minCol, maxCol);
      const ys = screenSpan(rowAxis(scrollY), minRow, maxRow);
      if (!xs || !ys) return null;
      return {
        x: xs.start,
        y: ys.start,
        w: xs.end - xs.start,
        h: ys.end - ys.start,
      };
    },
    [scrollX, scrollY],
  );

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
      const active = selection.getActiveCell();
      const focus = range ? range.end : active;
      // Whole rows/columns: don't jump to their far end
      const wholeRows = !!range && range.start.col === 0 && focus.col >= 999;
      const wholeCols = !!range && range.start.row === 0 && focus.row >= 9999;
      const col = wholeRows ? active.col : focus.col;
      const row = wholeCols ? active.row : focus.row;
      setScrollX((prev) => scrollToReveal(colAxis(prev), col, width));
      setScrollY((prev) => scrollToReveal(rowAxis(prev), row, height));
    });
    return unsub;
  }, []);

  // Check if mouse is on a column resize handle
  const getColResizeHandle = useCallback(
    (x: number, y: number): number | null => {
      if (y > HEADER_HEIGHT) return null; // Only in header
      return boundaryAt(colAxis(scrollX), x);
    },
    [scrollX],
  );

  // Check if mouse is on a row resize handle
  const getRowResizeHandle = useCallback(
    (x: number, y: number): number | null => {
      if (x > HEADER_WIDTH) return null; // Only in header
      return boundaryAt(rowAxis(scrollY), y);
    },
    [scrollY],
  );

  const getColAtX = useCallback(
    (x: number): number => indexAt(colAxis(scrollX), x),
    [scrollX],
  );

  const getRowAtY = useCallback(
    (y: number): number => indexAt(rowAxis(scrollY), y),
    [scrollY],
  );

  // Find cell at position
  const getCellAtPosition = useCallback(
    (x: number, y: number): { row: number; col: number } | null => {
      if (x < HEADER_WIDTH || y < HEADER_HEIGHT) return null;
      return { row: getRowAtY(y), col: getColAtX(x) };
    },
    [getColAtX, getRowAtY],
  );

  // The cell a right-click is about; on a row or column header, a cell in
  // that row or column
  const getContextTarget = useCallback(
    (x: number, y: number): { row: number; col: number } | null => {
      if (x <= HEADER_WIDTH && y <= HEADER_HEIGHT) return null;
      if (x <= HEADER_WIDTH) {
        return { row: getRowAtY(y), col: selection.getActiveCell().col };
      }
      if (y <= HEADER_HEIGHT) {
        return { row: selection.getActiveCell().row, col: getColAtX(x) };
      }
      return getCellAtPosition(x, y);
    },
    [getCellAtPosition, getColAtX, getRowAtY],
  );

  // Arrows in the headers where rows/columns are hidden: [axis, from, to]
  const getUnhideMarkers = useCallback((): {
    axis: "row" | "col";
    from: number;
    to: number;
    pos: number;
  }[] => {
    const markers: {
      axis: "row" | "col";
      from: number;
      to: number;
      pos: number;
    }[] = [];
    const sheet = store.getActiveSheet();
    if (sheet.hiddenCols?.length) {
      const last = Math.max(...sheet.hiddenCols);
      for (const [from, to] of hiddenRuns(
        (c) => store.isColHidden(c),
        0,
        last,
      )) {
        markers.push({ axis: "col", from, to, pos: screenX(from) });
      }
    }
    if (sheet.hiddenRows?.length) {
      const last = Math.max(...sheet.hiddenRows);
      for (const [from, to] of hiddenRuns(
        (r) => store.isRowHiddenByUser(r),
        0,
        last,
      )) {
        markers.push({ axis: "row", from, to, pos: screenY(from) });
      }
    }
    return markers;
  }, [screenX, screenY]);

  const getUnhideMarker = useCallback(
    (x: number, y: number) =>
      getUnhideMarkers().find((m) =>
        m.axis === "col"
          ? y <= HEADER_HEIGHT && x > HEADER_WIDTH && Math.abs(x - m.pos) <= 8
          : x <= HEADER_WIDTH && y > HEADER_HEIGHT && Math.abs(y - m.pos) <= 8,
      ),
    [getUnhideMarkers],
  );

  // Whether a right-click at (x, y) keeps the current selection: inside it,
  // or on the header of a selected whole row/column
  const keepsSelection = useCallback(
    (x: number, y: number): boolean => {
      const target = getContextTarget(x, y);
      if (!target) return false;
      const { minRow, maxRow, minCol, maxCol } = normalizeRange(
        selection.getEffectiveRange(),
      );
      if (x <= HEADER_WIDTH) {
        return (
          minCol === 0 &&
          maxCol >= 999 &&
          target.row >= minRow &&
          target.row <= maxRow
        );
      }
      if (y <= HEADER_HEIGHT) {
        return (
          minRow === 0 &&
          maxRow >= 9999 &&
          target.col >= minCol &&
          target.col <= maxCol
        );
      }
      return selection.isCellSelected(target.row, target.col);
    },
    [getContextTarget],
  );

  // The freeze bar under the pointer. With nothing frozen the bars sit on
  // the corner header; once frozen they can be grabbed along the grid.
  const getFreezeBar = useCallback(
    (x: number, y: number): "row" | "col" | null => {
      const rows = rowAxis(scrollY);
      const cols = colAxis(scrollX);
      if (Math.abs(y - frozenEdge(rows)) <= FREEZE_GRAB) {
        if (rows.frozen === 0 ? x <= HEADER_WIDTH : x > HEADER_WIDTH) {
          return "row";
        }
      }
      if (Math.abs(x - frozenEdge(cols)) <= FREEZE_GRAB) {
        if (cols.frozen === 0 ? y <= HEADER_HEIGHT : y > HEADER_HEIGHT) {
          return "col";
        }
      }
      return null;
    },
    [scrollX, scrollY],
  );

  // The column whose filter button is under the pointer
  const getFilterButton = useCallback(
    (x: number, y: number): { col: number; x: number; y: number } | null => {
      const filter = store.getFilter();
      const cell = getCellAtPosition(x, y);
      if (!filter || !cell || cell.row !== filter.range.start.row) return null;
      if (cell.col < filter.range.start.col || cell.col > filter.range.end.col)
        return null;
      const right = screenX(cell.col) + store.getColumnWidth(cell.col) - 3;
      const top =
        screenY(cell.row) + (store.getRowHeight(cell.row) - FILTER_BUTTON) / 2;
      if (x < right - FILTER_BUTTON || x > right) return null;
      if (y < top || y > top + FILTER_BUTTON) return null;
      return { col: cell.col, x: right, y: top + FILTER_BUTTON };
    },
    [getCellAtPosition, screenX, screenY],
  );

  // The dropdown arrow of a cell with a list rule (Data validation)
  const getValidationButton = useCallback(
    (
      x: number,
      y: number,
    ): { row: number; col: number; x: number; y: number } | null => {
      const cell = getCellAtPosition(x, y);
      if (!cell) return null;
      const rule = validationAt(cell.row, cell.col);
      if (!rule || !isListCriteria(rule.criteria)) return null;
      const left = screenX(cell.col);
      const right = left + store.getColumnWidth(cell.col);
      if (x < right - VALIDATION_BUTTON || x > right) return null;
      return {
        row: cell.row,
        col: cell.col,
        x: left,
        y: screenY(cell.row) + store.getRowHeight(cell.row),
      };
    },
    [getCellAtPosition, screenX, screenY],
  );

  // Check if mouse is over the selection's fill handle (bottom-right corner)
  const isOnFillHandle = useCallback(
    (x: number, y: number): boolean => {
      const rect = rangeRect(selection.getEffectiveRange());
      if (!rect) return false;
      return (
        Math.abs(x - (rect.x + rect.w)) <= 5 &&
        Math.abs(y - (rect.y + rect.h)) <= 5
      );
    },
    [rangeRect],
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
      const rect = rangeRect(range);
      if (!rect) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
      ctx.setLineDash([]);
    },
    [rangeRect],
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

    // Visible rows and columns, in a frozen part and a scrolling part
    const cols = colAxis(scrollX);
    const rows = rowAxis(scrollY);
    const colEdge = frozenEdge(cols);
    const rowEdge = frozenEdge(rows);
    type Part = {
      items: { index: number; pos: number; size: number }[];
      clipStart: number;
      clipEnd: number;
    };
    const buildPart = (
      axis: Axis,
      first: number,
      last: number,
      clipStart: number,
      clipEnd: number,
    ): Part => {
      const items: Part["items"] = [];
      let pos = screenStart(axis, first);
      for (let i = first; i <= last; i++) {
        const size = axis.size(i);
        // Hidden (filtered) rows take no space
        if (size > 0) items.push({ index: i, pos, size });
        pos += size;
      }
      return { items, clipStart, clipEnd };
    };
    const scrollCols = visibleScrollRange(cols, width);
    const scrollRows = visibleScrollRange(rows, height);
    const colParts = [
      buildPart(cols, 0, cols.frozen - 1, HEADER_WIDTH, colEdge),
      buildPart(cols, scrollCols.first, scrollCols.last, colEdge, width),
    ];
    const rowParts = [
      buildPart(rows, 0, rows.frozen - 1, HEADER_HEIGHT, rowEdge),
      buildPart(rows, scrollRows.first, scrollRows.last, rowEdge, height),
    ];
    const clipTo = (x: number, y: number, w: number, h: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    };

    const activeCell = selection.getActiveCell();
    const selectionRange = selection.getEffectiveRange();
    const filter = store.getFilter();

    // A cell with its conditional formatting applied, as drawn
    const conditionalStyle = activeSheetFormatter();
    const validator = activeSheetValidator();
    const notes = store.getActiveSheet().notes;

    // A cell with a note: a small dark triangle in its top-right corner
    const drawNoteMark = (cellX: number, cellY: number, cellWidth: number) => {
      const size = 6;
      const right = cellX + cellWidth;
      ctx.fillStyle = themeColors.textPrimary;
      ctx.beginPath();
      ctx.moveTo(right - size, cellY + 1);
      ctx.lineTo(right, cellY + 1);
      ctx.lineTo(right, cellY + 1 + size);
      ctx.closePath();
      ctx.fill();
    };
    const cellAt = (row: number, col: number): Cell | undefined => {
      const cell = store.getCell(row, col);
      const style = conditionalStyle?.(row, col);
      if (!style) return cell;
      const { dataBar: _bar, ...cellStyle } = style;
      if (Object.keys(cellStyle).length === 0) return cell;
      return {
        ...(cell ?? { value: null }),
        format: { ...cell?.format, ...cellStyle },
      };
    };

    // A line under text drawn at x (as aligned) around the middle y
    const drawUnderline = (
      text: string,
      x: number,
      middle: number,
      fontSize: number,
    ) => {
      const width = ctx.measureText(text).width;
      const left =
        ctx.textAlign === "center"
          ? x - width / 2
          : ctx.textAlign === "right"
            ? x - width
            : x;
      const y = Math.round(middle + fontSize * 0.5) + 0.5;
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + width, y);
      ctx.stroke();
    };

    // Hide the grid line at the left edge of (row, col), at x, under text
    // running across it: painted in that cell's own background
    const coverGridLine = (
      row: number,
      col: number,
      x: number,
      cellY: number,
      cellHeight: number,
    ) => {
      ctx.fillStyle = selection.isCellSelected(row, col)
        ? themeColors.selectionBg
        : (cellAt(row, col)?.format?.backgroundColor ?? themeColors.bgPrimary);
      ctx.fillRect(x, cellY + 1, 1, cellHeight - 1);
    };

    // A cell's value, clipped to the cell, or run on over the empty cells
    // next to it when it's text that doesn't fit (as in Excel)
    const drawCellText = (
      cell: Cell,
      row: number,
      col: number,
      cellX: number,
      cellY: number,
      cellWidth: number,
      cellHeight: number,
      canOverflow = false,
    ) => {
      const rawValue =
        cell.formula && cell.computedValue !== undefined
          ? cell.computedValue
          : cell.value;
      const filled = formulaEngine.formatValue(
        rawValue,
        displayFormat(cell, row, col),
        { fill: true },
      );
      // An accounting format spreads its text across the cell ("$" at the
      // left, the amount at the right)
      const fillParts = splitFill(filled);
      const displayValue = withoutFill(filled);
      if (!displayValue) return;
      const isError = formulaEngine.isErrorValue(rawValue);

      // Error values shown in red; links blue and underlined
      const link = !!cell.format?.link;
      ctx.fillStyle = isError
        ? themeColors.accentError
        : cell.format?.textColor ||
          (link ? LINK_COLOR : themeColors.textPrimary);
      const underline = link || !!cell.format?.underline;

      let fontStyle = "";
      if (cell.format?.bold) fontStyle += "bold ";
      if (cell.format?.italic) fontStyle += "italic ";
      const fontSize = cell.format?.fontSize || DEFAULT_FONT_SIZE;
      const fontFamily = cell.format?.fontFamily || DEFAULT_FONT_FAMILY;
      ctx.font = `${fontStyle}${fontSize}px ${fontFamily}`;

      const align = cellAlign(cell.format, rawValue, isError);
      ctx.textAlign = align;

      const alignX =
        align === "center"
          ? cellX + cellWidth / 2
          : align === "right"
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

      // Clip text to the cell, and the empty cells it runs on over
      let clipX = cellX;
      let clipW = cellWidth;
      if (
        canOverflow &&
        typeof rawValue === "string" &&
        !isError &&
        !cell.format?.wrap
      ) {
        const span = textOverflow(
          col,
          align,
          ctx.measureText(displayValue).width + 8,
          cellWidth,
          (c) =>
            isBlankCell(store.getCell(row, c)) && !store.getMergeAt(row, c),
          (c) => store.getColumnWidth(c),
          MAX_COLS,
        );
        if (span.left || span.right) {
          clipX -= span.left;
          clipW += span.left + span.right;
          // The grid lines the text runs across don't show through it
          const font = ctx.font;
          const fill = ctx.fillStyle;
          for (let c = col - 1, x = cellX; x > clipX; c--) {
            coverGridLine(row, c + 1, x, cellY, cellHeight);
            x -= store.getColumnWidth(c);
          }
          for (let c = col + 1, x = cellX + cellWidth; x < clipX + clipW; c++) {
            coverGridLine(row, c, x, cellY, cellHeight);
            x += store.getColumnWidth(c);
          }
          ctx.font = font;
          ctx.fillStyle = fill;
        }
      }
      clipTo(clipX, cellY, clipW, cellHeight);
      // A number with a fill doesn't wrap (Excel spreads it even in a
      // wrapped cell)
      if (cell.format?.wrap && !fillParts) {
        // Wrapped: as many lines as it takes, the block aligned as a whole
        const lines = wrapLines(
          displayValue,
          cellWidth - 8,
          (t) => ctx.measureText(t).width,
        );
        const lineHeight = wrapLineHeight(fontSize);
        const blockHeight = lines.length * lineHeight;
        ctx.textBaseline = "middle";
        let y =
          verticalAlign === "top"
            ? cellY + 4
            : verticalAlign === "bottom"
              ? cellY + cellHeight - 4 - blockHeight
              : cellY + (cellHeight - blockHeight) / 2;
        for (const line of lines) {
          ctx.fillText(line, alignX, y + lineHeight / 2);
          if (underline)
            drawUnderline(line, alignX, y + lineHeight / 2, fontSize);
          y += lineHeight;
        }
      } else if (fillParts) {
        const left = cellX + 4;
        const right = cellX + cellWidth - 4;
        ctx.textAlign = "left";
        ctx.fillText(fillParts.before, left, alignY);
        ctx.textAlign = "right";
        ctx.fillText(fillParts.after, right, alignY);
        if (fillParts.fill.trim()) {
          // A visible fill character repeats in the gap between them
          const from = left + ctx.measureText(fillParts.before).width;
          const to = right - ctx.measureText(fillParts.after).width;
          const step = ctx.measureText(fillParts.fill).width;
          const count = step > 0 ? Math.floor((to - from) / step) : 0;
          if (count > 0) {
            ctx.textAlign = "left";
            ctx.fillText(fillParts.fill.repeat(count), from, alignY);
          }
        }
      } else {
        ctx.fillText(displayValue, alignX, alignY);
        if (underline) {
          const middle =
            ctx.textBaseline === "top"
              ? alignY + fontSize / 2
              : ctx.textBaseline === "bottom"
                ? alignY - fontSize / 2
                : alignY;
          drawUnderline(displayValue, alignX, middle, fontSize);
        }
      }
      ctx.restore();

      // Reset font and baseline
      ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
    };

    // The dropdown button on a filter header cell (Google Sheets style):
    // a funnel on a filled chip when the column is filtered, else a sort-list
    const drawFilterButton = (
      cellX: number,
      cellY: number,
      cellWidth: number,
      cellHeight: number,
      filtered: boolean,
    ) => {
      const size = FILTER_BUTTON;
      const bx = cellX + cellWidth - 3 - size;
      const by = cellY + (cellHeight - size) / 2;
      ctx.fillStyle = filtered
        ? themeColors.accentPrimary
        : themeColors.gridHeaderBg;
      ctx.beginPath();
      ctx.roundRect(bx, by, size, size, 3);
      ctx.fill();
      ctx.strokeStyle = filtered
        ? themeColors.accentPrimary
        : themeColors.gridLine;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = filtered
        ? themeColors.bgPrimary
        : themeColors.gridHeaderText;
      ctx.strokeStyle = ctx.fillStyle;
      if (filtered) {
        ctx.beginPath();
        ctx.moveTo(bx + 4, by + 4.5);
        ctx.lineTo(bx + 12, by + 4.5);
        ctx.lineTo(bx + 9, by + 8.5);
        ctx.lineTo(bx + 9, by + 12);
        ctx.lineTo(bx + 7, by + 11);
        ctx.lineTo(bx + 7, by + 8.5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(bx + 4, by + 5, 8, 1.5);
        ctx.fillRect(bx + 5.5, by + 7.5, 5, 1.5);
        ctx.fillRect(bx + 7, by + 10, 2, 1.5);
      }
    };

    // Data validation: a dropdown arrow on list cells (like Excel's), and a
    // red corner mark on values that break the rule (like Google Sheets)
    const drawValidation = (
      cellX: number,
      cellY: number,
      cellWidth: number,
      cellHeight: number,
      list: boolean,
      invalid: boolean,
    ) => {
      if (list) {
        const cx = cellX + cellWidth - VALIDATION_BUTTON / 2;
        const cy = cellY + cellHeight / 2;
        ctx.fillStyle = themeColors.gridHeaderText;
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 2);
        ctx.lineTo(cx + 4, cy - 2);
        ctx.lineTo(cx, cy + 2.5);
        ctx.closePath();
        ctx.fill();
      }
      if (invalid) {
        const size = 7;
        const right = cellX + cellWidth;
        ctx.fillStyle = themeColors.accentError;
        ctx.beginPath();
        ctx.moveTo(right - size, cellY + 1);
        ctx.lineTo(right, cellY + 1);
        ctx.lineTo(right, cellY + 1 + size);
        ctx.closePath();
        ctx.fill();
      }
    };

    const drawCell = (
      row: number,
      col: number,
      cellX: number,
      cellY: number,
      cellWidth: number,
      cellHeight: number,
      merged = false,
    ) => {
      // Cell background
      const cell = cellAt(row, col);
      const isSelected = selection.isCellSelected(row, col);
      const isActive = selection.isCellActive(row, col);

      if (cell?.format?.backgroundColor) {
        ctx.fillStyle = cell.format.backgroundColor;
        ctx.fillRect(cellX, cellY, cellWidth, cellHeight);
      }
      // A data bar: fading to white, as Excel and LibreOffice draw them
      const bar = conditionalStyle?.(row, col)?.dataBar;
      if (bar) {
        const barX = cellX + 2;
        const barW = Math.max(1, (cellWidth - 4) * barWidth(bar.fraction));
        const gradient = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        gradient.addColorStop(0, bar.color);
        gradient.addColorStop(1, "#ffffff");
        ctx.fillStyle = gradient;
        ctx.fillRect(barX, cellY + 2, barW, cellHeight - 3);
      }
      // Find and replace matches
      if (findPanel.isHighlighted(activeSheetId, row, col)) {
        ctx.fillStyle = themeColors.findMatch;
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

      // Cell borders on the grid line, in Excel's widths (thin 1px, medium
      // 2px, thick 3px, double two lines) and dashes. Each cell draws its
      // top and left edges (the cells after it paint over its right and
      // bottom ones), taking the border of the cell above or to the left
      // where it has none of its own
      const fmt = cell?.format;
      const top =
        borderLine(fmt, "Top") ??
        borderLine(cellAt(row - 1, col)?.format, "Bottom");
      const left =
        borderLine(fmt, "Left") ??
        borderLine(cellAt(row, col - 1)?.format, "Right");
      if (top) drawBorder(ctx, top, cellX, cellY, cellWidth + 1, true);
      if (left) drawBorder(ctx, left, cellX, cellY, cellHeight + 1, false);

      if (cell) {
        // Text goes on after every cell's background and grid lines, so
        // text that runs on over the next cells isn't painted over
        const text = () =>
          drawCellText(
            cell,
            row,
            col,
            cellX,
            cellY,
            cellWidth,
            cellHeight,
            !merged,
          );
        if (pendingText) pendingText.push(text);
        else text();
      }

      if (notes?.[`${row},${col}`]) drawNoteMark(cellX, cellY, cellWidth);

      const validation = validator?.(row, col);
      if (validation) {
        drawValidation(
          cellX,
          cellY,
          cellWidth,
          cellHeight,
          validation.list && !(filter && isFilterHeader(filter, row, col)),
          validation.invalid,
        );
      }

      if (filter && isFilterHeader(filter, row, col)) {
        drawFilterButton(
          cellX,
          cellY,
          cellWidth,
          cellHeight,
          isColumnFiltered(filter.columns[col]),
        );
      }
    };

    // Merged cells that reach into the visible area
    const spanWidth = (from: number, to: number) => {
      let w = 0;
      for (let c = from; c <= to; c++) w += store.getColumnWidth(c);
      return w;
    };
    const spanHeight = (from: number, to: number) => {
      let h = 0;
      for (let r = from; r <= to; r++) h += store.getRowHeight(r);
      return h;
    };
    const visibleRows = rowParts.flatMap((p) => p.items.map((i) => i.index));
    const visibleCols = colParts.flatMap((p) => p.items.map((i) => i.index));
    const visibleArea = {
      start: {
        row: Math.min(...visibleRows, Infinity),
        col: Math.min(...visibleCols, Infinity),
      },
      end: {
        row: Math.max(...visibleRows, -1),
        col: Math.max(...visibleCols, -1),
      },
    };
    const visibleMerges = store
      .getMerges()
      .filter((m) => overlaps(m, visibleArea));
    const mergedKeys = new Set<string>();
    for (const m of visibleMerges) {
      for (let r = m.start.row; r <= m.end.row; r++) {
        for (let c = m.start.col; c <= m.end.col; c++) {
          mergedKeys.add(cellKey(r, c));
        }
      }
    }

    let pendingText: (() => void)[] | null = null;
    // Draw cells, one pane at a time so scrolled cells never cover frozen ones
    ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
    ctx.textBaseline = "middle";
    for (const rowPart of rowParts) {
      for (const colPart of colParts) {
        if (!rowPart.items.length || !colPart.items.length) continue;
        clipTo(
          colPart.clipStart,
          rowPart.clipStart,
          colPart.clipEnd - colPart.clipStart,
          rowPart.clipEnd - rowPart.clipStart,
        );
        pendingText = [];
        for (const r of rowPart.items) {
          for (const c of colPart.items) {
            if (mergedKeys.has(cellKey(r.index, c.index))) continue;
            drawCell(r.index, c.index, c.pos, r.pos, c.size, r.size);
          }
        }
        // Merged cells: drawn once, over their whole area
        for (const m of visibleMerges) {
          drawCell(
            m.start.row,
            m.start.col,
            screenX(m.start.col),
            screenY(m.start.row),
            spanWidth(m.start.col, m.end.col),
            spanHeight(m.start.row, m.end.row),
            true,
          );
        }
        for (const text of pendingText) text();
        pendingText = null;
        ctx.restore();
      }
    }

    // Get selection bounds for header highlighting
    const {
      minRow: selMinRow,
      maxRow: selMaxRow,
      minCol: selMinCol,
      maxCol: selMaxCol,
    } = normalizeRange(selectionRange);

    // Draw row headers
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(0, HEADER_HEIGHT, HEADER_WIDTH, height - HEADER_HEIGHT);
    ctx.textAlign = "center";

    for (const part of rowParts) {
      clipTo(0, part.clipStart, HEADER_WIDTH, part.clipEnd - part.clipStart);
      for (const { index: row, pos: rowY, size: rowHeight } of part.items) {
        const isRowSelected = row >= selMinRow && row <= selMaxRow;

        // Highlight header if row is selected
        ctx.fillStyle = isRowSelected
          ? themeColors.accentSecondary
          : themeColors.gridHeaderBg;
        ctx.fillRect(0, rowY, HEADER_WIDTH, rowHeight);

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
      ctx.restore();
    }

    // Draw column headers
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(HEADER_WIDTH, 0, width - HEADER_WIDTH, HEADER_HEIGHT);

    for (const part of colParts) {
      clipTo(part.clipStart, 0, part.clipEnd - part.clipStart, HEADER_HEIGHT);
      for (const { index: col, pos: colX, size: colWidth } of part.items) {
        const isColSelected = col >= selMinCol && col <= selMaxCol;

        // Highlight header if column is selected
        ctx.fillStyle = isColSelected
          ? themeColors.accentSecondary
          : themeColors.gridHeaderBg;
        ctx.fillRect(colX, 0, colWidth, HEADER_HEIGHT);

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
      ctx.restore();
    }

    // Reset font
    ctx.font = `${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;

    // Draw header corner
    ctx.fillStyle = themeColors.gridHeaderBg;
    ctx.fillRect(0, 0, HEADER_WIDTH, HEADER_HEIGHT);
    ctx.strokeStyle = themeColors.gridLine;
    ctx.strokeRect(0.5, 0.5, HEADER_WIDTH, HEADER_HEIGHT);

    // Arrows where rows/columns are hidden (click to show them again)
    for (const m of getUnhideMarkers()) {
      const vertical = m.axis === "col";
      const edge = vertical ? HEADER_WIDTH : HEADER_HEIGHT;
      if (m.pos <= edge) continue;
      ctx.fillStyle = themeColors.accentPrimary;
      const arrow = (cx: number, cy: number, dir: -1 | 1) => {
        ctx.beginPath();
        if (vertical) {
          ctx.moveTo(cx + dir * 4, cy);
          ctx.lineTo(cx, cy - 4);
          ctx.lineTo(cx, cy + 4);
        } else {
          ctx.moveTo(cx, cy + dir * 4);
          ctx.lineTo(cx - 4, cy);
          ctx.lineTo(cx + 4, cy);
        }
        ctx.closePath();
        ctx.fill();
      };
      if (vertical) {
        ctx.fillRect(m.pos - 0.5, 3, 1, HEADER_HEIGHT - 6);
        arrow(m.pos - 2, HEADER_HEIGHT / 2, -1);
        arrow(m.pos + 2, HEADER_HEIGHT / 2, 1);
      } else {
        ctx.fillRect(4, m.pos - 0.5, HEADER_WIDTH - 8, 1);
        arrow(HEADER_WIDTH / 2, m.pos - 2, -1);
        arrow(HEADER_WIDTH / 2, m.pos + 2, 1);
      }
    }

    // Freeze bars (Google Sheets style): thick grey lines under the frozen
    // rows / right of the frozen columns, or on the corner when none are
    ctx.fillStyle = themeColors.freezeBar;
    if (rows.frozen > 0) ctx.fillRect(0, rowEdge - 2, width, 4);
    else ctx.fillRect(0, HEADER_HEIGHT - 4, HEADER_WIDTH, 4);
    if (cols.frozen > 0) ctx.fillRect(colEdge - 2, 0, 4, height);
    else ctx.fillRect(HEADER_WIDTH - 4, 0, 4, HEADER_HEIGHT);

    // Overlays stay inside the cell area
    clipTo(
      HEADER_WIDTH,
      HEADER_HEIGHT,
      width - HEADER_WIDTH,
      height - HEADER_HEIGHT,
    );

    // Draw active cell with white background (to stand out from selection)
    const activeMerge = store.getMergeAt(activeCell.row, activeCell.col);
    const activeRange = activeMerge ?? { start: activeCell, end: activeCell };
    const activeRect = rangeRect(activeRange);
    const activeWidth = spanWidth(activeRange.start.col, activeRange.end.col);
    const activeHeight = spanHeight(activeRange.start.row, activeRange.end.row);
    if (activeRect) {
      const activeCellData = cellAt(activeCell.row, activeCell.col);
      clipTo(activeRect.x, activeRect.y, activeRect.w, activeRect.h);
      // Background for active cell if it doesn't have a custom background
      // (none on an empty cell, which may have text running over it)
      if (
        !activeCellData?.format?.backgroundColor &&
        !(isBlankCell(activeCellData) && !activeMerge)
      ) {
        ctx.fillStyle = themeColors.bgPrimary;
        ctx.fillRect(activeRect.x, activeRect.y, activeRect.w, activeRect.h);
      }
      // Redraw active cell content (at its real position, in case it is
      // partly scrolled under the frozen panes)
      if (activeCellData) {
        drawCellText(
          activeCellData,
          activeCell.row,
          activeCell.col,
          screenX(activeCell.col),
          screenY(activeCell.row),
          activeWidth,
          activeHeight,
        );
      }
      if (notes?.[`${activeCell.row},${activeCell.col}`]) {
        drawNoteMark(
          screenX(activeCell.col),
          screenY(activeCell.row),
          store.getColumnWidth(activeCell.col),
        );
      }
      const activeValidation = validator?.(activeCell.row, activeCell.col);
      if (activeValidation) {
        drawValidation(
          screenX(activeCell.col),
          screenY(activeCell.row),
          store.getColumnWidth(activeCell.col),
          store.getRowHeight(activeCell.row),
          activeValidation.list &&
            !(filter && isFilterHeader(filter, activeCell.row, activeCell.col)),
          activeValidation.invalid,
        );
      }
      if (filter && isFilterHeader(filter, activeCell.row, activeCell.col)) {
        drawFilterButton(
          screenX(activeCell.col),
          screenY(activeCell.row),
          store.getColumnWidth(activeCell.col),
          store.getRowHeight(activeCell.row),
          isColumnFiltered(filter.columns[activeCell.col]),
        );
      }
      ctx.restore();
    }

    // Where everyone else editing this workbook is: their selection in
    // their colour, with their name on a tab above it
    const activeName = store.getActiveSheet().name;
    for (const person of presence.get()) {
      if (!person.where || person.where.sheet !== activeName) continue;
      const rect = rangeRect(person.where.range);
      if (!rect) continue;
      ctx.fillStyle = person.color + "1f";
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.strokeStyle = person.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
      if (person.name) {
        ctx.font = `600 11px ${DEFAULT_FONT_FAMILY}`;
        const labelW = ctx.measureText(person.name).width + 8;
        const labelH = 16;
        const lx = rect.x + rect.w - labelW;
        const ly =
          rect.y - labelH >= HEADER_HEIGHT ? rect.y - labelH : rect.y + rect.h;
        ctx.fillStyle = person.color;
        ctx.fillRect(lx, ly, labelW, labelH);
        ctx.fillStyle = "#ffffff";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(person.name, lx + 4, ly + labelH / 2 + 0.5);
      }
    }

    // Draw selection border (outer)
    const selRect = rangeRect(selectionRange);
    if (selRect) {
      // Selection border
      ctx.strokeStyle = themeColors.accentPrimary;
      ctx.lineWidth = 2;
      ctx.strokeRect(
        selRect.x + 1,
        selRect.y + 1,
        selRect.w - 2,
        selRect.h - 2,
      );

      // Fill handle (small blue square at bottom-right)
      const handleSize = 8;
      const handleX = selRect.x + selRect.w - handleSize / 2 - 1;
      const handleY = selRect.y + selRect.h - handleSize / 2 - 1;
      ctx.fillStyle = themeColors.accentPrimary;
      ctx.fillRect(handleX, handleY, handleSize, handleSize);
      // Border on fill handle
      ctx.strokeStyle = themeColors.bgPrimary;
      ctx.lineWidth = 1;
      ctx.strokeRect(handleX, handleY, handleSize, handleSize);
    }

    // Draw active cell border (thicker, on top)
    if (activeRect) {
      ctx.strokeStyle = themeColors.accentPrimary;
      ctx.lineWidth = 3;
      ctx.strokeRect(
        activeRect.x + 0.5,
        activeRect.y + 0.5,
        activeRect.w - 1,
        activeRect.h - 1,
      );
    }

    // Copy/cut marquee ("marching ants")
    const marker = clipboard.getMarker();
    if (marker) {
      strokeRangeDashed(ctx, marker.range, themeColors.accentPrimary);
    }

    // Format painter: the cells the formats come from
    const painterSource = formatPainter.sourceRange();
    if (painterSource) {
      strokeRangeDashed(ctx, painterSource, themeColors.accentPrimary);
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
      const { color } = ref;
      const rect = rangeRect(ref.range);
      if (!rect) continue;

      // Draw colored fill (semi-transparent)
      ctx.fillStyle = color + "30"; // 30 = ~19% opacity
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

      // Draw colored border (thicker, more prominent)
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      ctx.strokeRect(rect.x + 1.5, rect.y + 1.5, rect.w - 3, rect.h - 3);

      // Draw corner handles for each reference (Google Sheets style)
      const handleSize = 6;
      ctx.fillStyle = color;
      // Bottom-right corner handle
      ctx.fillRect(
        rect.x + rect.w - handleSize,
        rect.y + rect.h - handleSize,
        handleSize,
        handleSize,
      );
    }

    // Draw formula selecting range (live preview while dragging)
    if (formulaSelectingRange) {
      const { startRow, startCol, endRow, endCol } = formulaSelectingRange;
      const rect = rangeRect({
        start: { row: startRow, col: startCol },
        end: { row: endRow, col: endCol },
      });
      if (rect) {
        // Draw dashed border for live selection
        ctx.strokeStyle = themeColors.accentPrimary;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
        ctx.setLineDash([]);

        // Semi-transparent fill
        ctx.fillStyle = themeColors.selectionBg;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
    }

    ctx.restore();

    // Freeze bar being dragged, and the boundary it will snap to
    if (freezeDrag) {
      const axis = freezeDrag.axis === "row" ? rows : cols;
      const count = freezeCountAt(axis, freezeDrag.pos);
      const snap =
        count <= axis.frozen
          ? screenStart({ ...axis, frozen: Infinity }, count)
          : screenStart(axis, count);
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = themeColors.freezeBar;
      if (freezeDrag.axis === "row") {
        ctx.fillRect(0, freezeDrag.pos - 2, width, 4);
        ctx.fillStyle = themeColors.accentPrimary;
        ctx.fillRect(0, snap - 1, width, 2);
      } else {
        ctx.fillRect(freezeDrag.pos - 2, 0, 4, height);
        ctx.fillStyle = themeColors.accentPrimary;
        ctx.fillRect(snap - 1, 0, 2, height);
      }
      ctx.globalAlpha = 1;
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
    screenX,
    screenY,
    rangeRect,
    version,
    formulaRefs,
    formulaSelectingRange,
    isEditingFormula,
    themeColors,
    fillPreview,
    freezeDrag,
    strokeRangeDashed,
    getUnhideMarkers,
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

  // Window-level listeners while dragging a freeze bar
  const freezeDragPos = useRef(0);
  const freezeDragAxis = freezeDrag?.axis;
  useEffect(() => {
    if (!freezeDragAxis) return;

    const handleMove = (e: MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const { width, height } = dimensionsRef.current;
      // Keep some of the grid scrollable
      const pos =
        freezeDragAxis === "row"
          ? Math.min(Math.max(e.clientY - rect.top, HEADER_HEIGHT), height - 48)
          : Math.min(Math.max(e.clientX - rect.left, HEADER_WIDTH), width - 80);
      freezeDragPos.current = pos;
      setFreezeDrag({ axis: freezeDragAxis, pos });
    };

    const handleUp = () => {
      const frozen = store.getFrozen();
      if (freezeDragAxis === "row") {
        const rows = freezeCountAt(rowAxis(scrollY), freezeDragPos.current);
        if (rows !== frozen.rows) {
          freeze(rows, frozen.cols);
          setScrollY(0);
        }
      } else {
        const cols = freezeCountAt(colAxis(scrollX), freezeDragPos.current);
        if (cols !== frozen.cols) {
          freeze(frozen.rows, cols);
          setScrollX(0);
        }
      }
      setFreezeDrag(null);
    };

    window.addEventListener("mousemove", handleMove);
    window.addEventListener("mouseup", handleUp);
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
    };
  }, [freezeDragAxis, scrollX, scrollY]);

  // Mouse handlers
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Right-click keeps the selection it lands in (for the context menu)
      if (e.button === 2 && keepsSelection(x, y)) return;

      // Grab a freeze bar to freeze (or unfreeze) rows / columns
      const bar = isEditingFormula ? null : getFreezeBar(x, y);
      if (bar) {
        e.preventDefault();
        freezeDragPos.current = bar === "row" ? y : x;
        setFreezeDrag({ axis: bar, pos: freezeDragPos.current });
        return;
      }

      // The arrows where rows/columns are hidden show them again
      const marker = isEditingFormula ? undefined : getUnhideMarker(x, y);
      if (marker) {
        e.preventDefault();
        unhide(marker.axis, marker.from, marker.to);
        return;
      }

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

      // A filter header's dropdown button
      const filterButton = isEditingFormula ? null : getFilterButton(x, y);
      if (filterButton) {
        e.preventDefault();
        setFilterMenu(filterButton);
        return;
      }

      // A list cell's dropdown arrow: select the cell and open its list
      const validationButton =
        isEditingFormula || e.button !== 0 ? null : getValidationButton(x, y);
      if (validationButton) {
        e.preventDefault();
        selection.setActiveCell(validationButton.row, validationButton.col);
        setValidationMenu(validationButton);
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
          // Shift+click extends from the active column
          const anchor = e.shiftKey ? selection.getActiveCell().col : col;
          selection.selectColumn(anchor);
          if (col !== anchor) {
            selection.setSelection({
              start: { row: 0, col: Math.min(anchor, col) },
              end: { row: 9999, col: Math.max(anchor, col) },
            });
          }
          headerDragRef.current = { type: "col", anchor };
          return;
        }
        if (x <= HEADER_WIDTH && y > HEADER_HEIGHT) {
          const row = getRowAtY(y);
          const anchor = e.shiftKey ? selection.getActiveCell().row : row;
          selection.selectRow(anchor);
          if (row !== anchor) {
            selection.setSelection({
              start: { row: Math.min(anchor, row), col: 0 },
              end: { row: Math.max(anchor, row), col: 999 },
            });
          }
          headerDragRef.current = { type: "row", anchor };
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

      // Ctrl+click (⌘+click) follows a cell's link, like Excel
      const linkClick = cell && (e.metaKey || e.ctrlKey) && e.button === 0;
      const link = linkClick && !isEditingFormula && linkAt(cell.row, cell.col);
      if (link) {
        e.preventDefault();
        openLink(link);
        return;
      }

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
      getFreezeBar,
      getFilterButton,
      getValidationButton,
      keepsSelection,
      getUnhideMarker,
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
      if (!isEditingFormula && getFreezeBar(x, y)) {
        setCursor("grab");
      } else if (
        !isEditingFormula &&
        (getFilterButton(x, y) || getValidationButton(x, y))
      ) {
        setCursor("pointer");
      } else if (colResize !== null) {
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

      // Pointing at a cell with a note shows it
      if (!resizing && !selection.isSelectingNow()) {
        const over = getCellAtPosition(x, y);
        const noted = over && getNote(over.row, over.col) ? over : null;
        setHoverNote((prev) =>
          prev?.row === noted?.row && prev?.col === noted?.col ? prev : noted,
        );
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
      getFreezeBar,
      getFilterButton,
      getValidationButton,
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
    const selecting = selection.isSelectingNow();
    selection.endSelection();
    // Format painter: the cells just selected take the formats
    if (selecting && formatPainter.isActive()) {
      const painted = formatPainter.paint(selection.getEffectiveRange());
      if (painted) selection.setSelection(painted);
    }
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

  // One-finger swipe pans the grid on touch screens, both ways, with a
  // little momentum on release. A tap still selects (the browser's
  // compatibility mouse events fire only when the finger didn't move).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const SLOP = 6; // px before a touch counts as a swipe
    let last: { x: number; y: number; t: number } | null = null;
    let start: { x: number; y: number } | null = null;
    let panning = false;
    let lock: "x" | "y" | null = null;
    let vx = 0;
    let vy = 0;
    let frame = 0;

    const stopGlide = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const panBy = (dx: number, dy: number) => {
      if (dx) setScrollX((prev) => Math.max(0, prev + dx));
      if (dy) setScrollY((prev) => Math.max(0, prev + dy));
    };

    const onStart = (e: TouchEvent) => {
      stopGlide();
      if (e.touches.length !== 1) {
        last = start = null;
        return;
      }
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY };
      last = { ...start, t: e.timeStamp };
      panning = false;
      lock = null;
      vx = vy = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!last || !start || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!panning) {
        const ax = Math.abs(t.clientX - start.x);
        const ay = Math.abs(t.clientY - start.y);
        if (Math.max(ax, ay) < SLOP) return;
        panning = true;
        // A mostly straight swipe sticks to its axis, like native lists
        lock = ax > ay * 2 ? "x" : ay > ax * 2 ? "y" : null;
      }
      e.preventDefault();
      const dx = lock === "y" ? 0 : last.x - t.clientX;
      const dy = lock === "x" ? 0 : last.y - t.clientY;
      const dt = Math.max(1, e.timeStamp - last.t);
      // Smoothed px per ms, for the glide on release
      vx = 0.8 * (dx / dt) + 0.2 * vx;
      vy = 0.8 * (dy / dt) + 0.2 * vy;
      last = { x: t.clientX, y: t.clientY, t: e.timeStamp };
      panBy(dx, dy);
    };

    const onEnd = (e: TouchEvent) => {
      if (!panning || !last) {
        last = start = null;
        return;
      }
      // A finger that rested before lifting doesn't glide
      if (e.timeStamp - last.t > 80) vx = vy = 0;
      last = start = null;
      panning = false;
      let prev = performance.now();
      const glide = (now: number) => {
        const dt = Math.min(32, now - prev);
        prev = now;
        const decay = Math.pow(0.995, dt);
        vx *= decay;
        vy *= decay;
        if (Math.abs(vx) < 0.02 && Math.abs(vy) < 0.02) {
          frame = 0;
          return;
        }
        panBy(vx * dt, vy * dt);
        frame = requestAnimationFrame(glide);
      };
      frame = requestAnimationFrame(glide);
    };

    canvas.addEventListener("touchstart", onStart, { passive: true });
    canvas.addEventListener("touchmove", onMove, { passive: false });
    canvas.addEventListener("touchend", onEnd);
    canvas.addEventListener("touchcancel", onEnd);
    return () => {
      stopGlide();
      canvas.removeEventListener("touchstart", onStart);
      canvas.removeEventListener("touchmove", onMove);
      canvas.removeEventListener("touchend", onEnd);
      canvas.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  // Clipboard actions shared by keyboard shortcuts and the context menu
  const doCopy = useCallback((mode: "copy" | "cut") => {
    const tsv = clipboard.copy(mode);
    navigator.clipboard?.writeText(tsv).catch(() => {
      // System clipboard unavailable; the internal clipboard still works
    });
  }, []);

  // Menu paste (no paste event to read): ask the async clipboard API for the
  // HTML too, so a table copied from a web page or Excel keeps its cells
  const doPaste = useCallback((special?: PasteSpecial) => {
    readSystemClipboard().then(({ text, html }) =>
      clipboard.paste(text, special, html),
    );
  }, []);

  // Ctrl/Cmd+V: the browser's own paste event carries the clipboard (text and
  // HTML) without a permission prompt, which navigator.clipboard.readText()
  // needs and Firefox, Safari and the desktop app deny. The keydown only
  // notes the paste kind; if no paste event follows (a webview that sends
  // none outside text fields) it falls back to the async API.
  const pendingPaste = useRef<{
    special?: PasteSpecial;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const startKeyPaste = useCallback(
    (special?: PasteSpecial) => {
      if (pendingPaste.current) clearTimeout(pendingPaste.current.timer);
      pendingPaste.current = {
        special,
        timer: setTimeout(() => {
          pendingPaste.current = null;
          doPaste(special);
        }, 150),
      };
    },
    [doPaste],
  );
  useEffect(() => {
    const handlePasteEvent = (e: ClipboardEvent) => {
      if (isTextEntryTarget(e.target)) return;
      const pending = pendingPaste.current;
      if (pending) clearTimeout(pending.timer);
      pendingPaste.current = null;
      const data = e.clipboardData;
      if (!data) {
        if (pending) doPaste(pending.special);
        return;
      }
      e.preventDefault();
      const text = data.getData("text/plain");
      const html = data.getData("text/html");
      clipboard.paste(text || (html ? "" : null), pending?.special, html);
    };
    window.addEventListener("paste", handlePasteEvent);
    return () => window.removeEventListener("paste", handlePasteEvent);
  }, [doPaste]);

  // Global keyboard handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if we're in an input/textarea or a panel (find and replace)
      if (isTextEntryTarget(e.target)) return;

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
          formatPainter.stop();
          break;
        case "F2":
          // Shift+F2 adds or edits the cell's note, like Excel
          if (e.shiftKey) noteEditor.open(activeCell.row, activeCell.col);
          else onCellEdit(activeCell.row, activeCell.col);
          e.preventDefault();
          break;
        default:
          if (mod && !e.altKey) {
            const key = e.key.toLowerCase();
            if (key === "l" && e.shiftKey) {
              // Create / remove the filter, like Google Sheets
              if (store.getFilter()) removeFilter();
              else createFilter();
              e.preventDefault();
            } else if (key === "a") {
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
              // Ctrl+Shift+V pastes values only, like Google Sheets. No
              // preventDefault: the paste event that follows brings the data
              startKeyPaste(e.shiftKey ? "values" : undefined);
            } else if (key === "k") {
              // Insert > Link, like Excel
              linkDialog.open(activeCell.row, activeCell.col);
              e.preventDefault();
            } else if (key === "p") {
              // File > Print, like Excel
              printDialog.show();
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
  }, [onCellEdit, doCopy, startKeyPaste]);

  // Context menu handler
  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const cell = getContextTarget(x, y);

      if (cell) {
        // Select the cell (or the row/column of a header) if not already selected
        if (!keepsSelection(x, y)) {
          if (x <= HEADER_WIDTH) selection.selectRow(cell.row);
          else if (y <= HEADER_HEIGHT) selection.selectColumn(cell.col);
          else selection.setActiveCell(cell.row, cell.col);
        }
        setContextMenu({
          position: { x: e.clientX, y: e.clientY },
          row: cell.row,
          col: cell.col,
        });
      }
    },
    [getContextTarget, keepsSelection],
  );

  // Context menu actions work on every selected row/column, like Google
  // Sheets ("Insert 3 rows above")
  const selectedSpan = useCallback(() => {
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(
      selection.getEffectiveRange(),
    );
    return {
      row: minRow,
      rows: maxRow - minRow + 1,
      col: minCol,
      cols: maxCol - minCol + 1,
      wholeRows: minCol === 0 && maxCol >= 999,
      wholeCols: minRow === 0 && maxRow >= 9999,
    };
  }, []);

  const handleInsertRowAbove = useCallback(() => {
    const { row, rows } = selectedSpan();
    insertRows(row, rows);
  }, [selectedSpan]);

  const handleInsertRowBelow = useCallback(() => {
    const { row, rows } = selectedSpan();
    insertRows(row + rows, rows);
  }, [selectedSpan]);

  const handleDeleteRow = useCallback(() => {
    const { row, rows } = selectedSpan();
    deleteRows(row, rows);
  }, [selectedSpan]);

  const handleInsertColumnLeft = useCallback(() => {
    const { col, cols } = selectedSpan();
    insertColumns(col, cols);
  }, [selectedSpan]);

  const handleInsertColumnRight = useCallback(() => {
    const { col, cols } = selectedSpan();
    insertColumns(col + cols, cols);
  }, [selectedSpan]);

  const handleDeleteColumn = useCallback(() => {
    const { col, cols } = selectedSpan();
    deleteColumns(col, cols);
  }, [selectedSpan]);

  // Sort a selected range by its active column, or the whole sheet by the
  // clicked column (Google Sheets' "Sort range" / "Sort sheet")
  const sortFromContextMenu = useCallback(
    (ascending: boolean) => {
      if (selectionIsRange(selection.getEffectiveRange())) {
        sortTargetRange(ascending);
      } else if (contextMenu) {
        sortSheet(contextMenu.col, ascending);
      }
    },
    [contextMenu],
  );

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
          cursor: freezeDrag
            ? "grabbing"
            : cursor === "default" && formatPainter.isActive()
              ? PAINT_CURSOR
              : cursor,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          handleMouseUp();
          setHoverNote(null);
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />
      {(() => {
        // The selected cell's link, under the cell
        const active = selection.getActiveCell();
        const range = selection.getEffectiveRange();
        const single =
          range.start.row === range.end.row &&
          range.start.col === range.end.col;
        const link =
          canvasFocused && single && !contextMenu && !isEditingFormula
            ? linkAt(active.row, active.col)
            : undefined;
        if (!link) return null;
        const top = screenY(active.row) + store.getRowHeight(active.row) + 2;
        if (top < HEADER_HEIGHT || top > dimensions.height - 30) return null;
        return (
          <LinkChip
            row={active.row}
            col={active.col}
            link={link}
            x={screenX(active.col)}
            y={top}
          />
        );
      })()}
      {linkDialogCell && (
        <LinkDialog
          row={linkDialogCell.row}
          col={linkDialogCell.col}
          onClose={() => {
            linkDialog.close();
            canvasRef.current?.focus();
          }}
        />
      )}
      {printOpen && (
        <PrintDialog
          onClose={() => {
            printDialog.close();
            canvasRef.current?.focus();
          }}
        />
      )}
      {filterMenu && (
        <FilterMenu
          col={filterMenu.col}
          anchorX={filterMenu.x}
          anchorY={filterMenu.y}
          onClose={() => {
            setFilterMenu(null);
            canvasRef.current?.focus();
          }}
        />
      )}
      {hoverNote &&
        !editingNote &&
        !contextMenu &&
        getNote(hoverNote.row, hoverNote.col) && (
          <NoteBubble
            text={getNote(hoverNote.row, hoverNote.col)!}
            x={screenX(hoverNote.col) + store.getColumnWidth(hoverNote.col) + 4}
            y={screenY(hoverNote.row)}
          />
        )}
      {editingNote && (
        <NoteEditorPopup
          row={editingNote.row}
          col={editingNote.col}
          x={
            screenX(editingNote.col) + store.getColumnWidth(editingNote.col) + 4
          }
          y={screenY(editingNote.row)}
          onClose={() => {
            noteEditor.close();
            canvasRef.current?.focus();
          }}
        />
      )}
      {validationMenu && (
        <ValidationMenu
          row={validationMenu.row}
          col={validationMenu.col}
          anchorX={validationMenu.x}
          anchorY={validationMenu.y}
          onClose={() => {
            setValidationMenu(null);
            canvasRef.current?.focus();
          }}
        />
      )}
      {contextMenu && (
        <ContextMenu
          position={contextMenu.position}
          row={contextMenu.row}
          col={contextMenu.col}
          onClose={() => setContextMenu(null)}
          onCut={() => doCopy("cut")}
          onCopy={() => doCopy("copy")}
          onPaste={() => doPaste()}
          onPasteSpecial={doPaste}
          onHideRows={
            !selectedSpan().wholeRows
              ? undefined
              : () => hide("row", selectedSpan().row, selectedSpan().rows)
          }
          onUnhideRows={
            selectedSpan().wholeRows &&
            hasHidden(
              "row",
              selectedSpan().row,
              selectedSpan().row + selectedSpan().rows - 1,
            )
              ? () =>
                  unhide(
                    "row",
                    selectedSpan().row,
                    selectedSpan().row + selectedSpan().rows - 1,
                  )
              : undefined
          }
          onHideColumns={
            !selectedSpan().wholeCols
              ? undefined
              : () => hide("col", selectedSpan().col, selectedSpan().cols)
          }
          onUnhideColumns={
            selectedSpan().wholeCols &&
            hasHidden(
              "col",
              selectedSpan().col,
              selectedSpan().col + selectedSpan().cols - 1,
            )
              ? () =>
                  unhide(
                    "col",
                    selectedSpan().col,
                    selectedSpan().col + selectedSpan().cols - 1,
                  )
              : undefined
          }
          rowCount={selectedSpan().wholeCols ? 0 : selectedSpan().rows}
          colCount={selectedSpan().wholeRows ? 0 : selectedSpan().cols}
          onInsertRowAbove={handleInsertRowAbove}
          onInsertRowBelow={handleInsertRowBelow}
          onDeleteRow={handleDeleteRow}
          onInsertColumnLeft={handleInsertColumnLeft}
          onInsertColumnRight={handleInsertColumnRight}
          onDeleteColumn={handleDeleteColumn}
          onClearContents={handleClearContents}
          noteLabel={
            getNote(contextMenu.row, contextMenu.col)
              ? "Edit note"
              : "Insert note"
          }
          onEditNote={() => noteEditor.open(contextMenu.row, contextMenu.col)}
          linkLabel={
            linkAt(contextMenu.row, contextMenu.col)
              ? "Edit link"
              : "Insert link"
          }
          onEditLink={() => linkDialog.open(contextMenu.row, contextMenu.col)}
          onRemoveLinks={
            hasLinksIn(selection.getEffectiveRange())
              ? () => removeLinks(selection.getEffectiveRange())
              : undefined
          }
          onDeleteNotes={
            hasNotesIn(selection.getEffectiveRange())
              ? () => clearNotesIn(selection.getEffectiveRange())
              : undefined
          }
          sortLabel={
            selectionIsRange(selection.getEffectiveRange())
              ? "Sort range"
              : `Sort sheet by column ${colToLetter(contextMenu.col)}`
          }
          onSortAscending={() => sortFromContextMenu(true)}
          onSortDescending={() => sortFromContextMenu(false)}
          hasFilter={!!store.getFilter()}
          onToggleFilter={() =>
            store.getFilter() ? removeFilter() : createFilter()
          }
        />
      )}
    </div>
  );
}
