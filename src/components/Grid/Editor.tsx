import React, {
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useState,
} from "react";
import { store } from "../../engine/store";
import { selection } from "../../engine/selection";
import { history } from "../../engine/history";
import {
  commitCellInput,
  applyCellData,
  parseUserInput,
} from "../../engine/cellOps";
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_FAMILY,
  FormulaReference,
} from "../../engine/types";
import {
  getFunctionSuggestions,
  extractFunctionAtCursor,
  findCurrentFunction,
  FunctionDef,
} from "../../engine/functions";
import { formulaEngine } from "../../engine/formulas";
import { isErrorValue } from "../../engine/formulaUtils";
import { FormulaAutocomplete, ParameterHint } from "../FormulaAutocomplete";
import "./Editor.css";

const HEADER_HEIGHT = 24;
const HEADER_WIDTH = 50;
// Text box metrics: 2px border + 2px padding + 16px line = a 24px row
const EDITOR_PADDING = "2px 6px";
const EDITOR_LINE_HEIGHT = 16;
const EDITOR_CHROME_X = 6 * 2 + 2 * 2;

let measureCtx: CanvasRenderingContext2D | null = null;
function measureTextWidth(text: string, font: string): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 7;
  measureCtx.font = font;
  return Math.max(
    ...text.split("\n").map((line) => measureCtx!.measureText(line).width),
  );
}

// Characters after which an arrow key starts selecting a cell reference
const REF_INSERTION_POINT = /[=+\-*/(<>,^&:!]\s*$/;

interface CellEditorProps {
  row: number;
  col: number;
  /** Tab of the edited cell; commits go there even if another tab is shown */
  sheetId?: string;
  scrollX: number;
  scrollY: number;
  onClose: () => void;
  onValueChange: (value: string) => void;
  onCursorChange?: (position: number) => void;
  onCancelRangeSelect?: () => void;
  /** Arrow-key reference navigation while editing a formula. Returns true if handled. */
  onRefNav?: (deltaRow: number, deltaCol: number, extend: boolean) => boolean;
  isRefNavActive?: boolean;
  /** True when editing started by typing: arrows commit and move to the next cell. */
  quickEdit?: boolean;
  value: string;
  cursorPosition?: number;
  formulaRefs?: FormulaReference[];
  isSelectingRange?: boolean;
}

export function CellEditor({
  row,
  col,
  sheetId,
  scrollX,
  scrollY,
  onClose,
  onValueChange,
  onCursorChange,
  onCancelRangeSelect,
  onRefNav,
  isRefNavActive = false,
  quickEdit = false,
  value,
  cursorPosition,
  formulaRefs = [],
  isSelectingRange = false,
}: CellEditorProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<FunctionDef[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [autocompletePos, setAutocompletePos] = useState<{
    start: number;
    name: string;
  } | null>(null);
  const [localCursorPos, setLocalCursorPos] = useState(value.length);

  // Parameter hint state
  const [paramHint, setParamHint] = useState<{
    fn: FunctionDef;
    paramIndex: number;
  } | null>(null);

  // Update autocomplete when value or cursor changes
  useEffect(() => {
    if (!value.startsWith("=")) {
      setSuggestions([]);
      setParamHint(null);
      return;
    }

    const fnAtCursor = extractFunctionAtCursor(value, localCursorPos);
    if (fnAtCursor && fnAtCursor.name.length > 0) {
      const matches = getFunctionSuggestions(fnAtCursor.name);
      setSuggestions(matches);
      setSelectedIndex(0);
      setAutocompletePos(fnAtCursor);
      setParamHint(null);
    } else {
      setSuggestions([]);
      setAutocompletePos(null);

      const currentFn = findCurrentFunction(value, localCursorPos);
      setParamHint(currentFn);
    }
  }, [value, localCursorPos]);

  // Live result preview above the editor, like Google Sheets
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!value.startsWith("=")) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(
      () => setPreview(formulaEngine.previewFormula(value)),
      250,
    );
    return () => clearTimeout(timer);
  }, [value]);

  // Calculate position
  const getColX = (c: number): number => {
    let x = HEADER_WIDTH;
    for (let i = 0; i < c; i++) {
      x += store.getColumnWidth(i);
    }
    return x;
  };

  const getRowY = (r: number): number => {
    let y = HEADER_HEIGHT;
    for (let i = 0; i < r; i++) {
      y += store.getRowHeight(i);
    }
    return y;
  };

  const cellX = getColX(col) - scrollX;
  const cellY = getRowY(row) - scrollY;
  const cellWidth = store.getColumnWidth(col);
  const cellHeight = store.getRowHeight(row);

  useEffect(() => {
    inputRef.current?.focus();
    // Caret at the end (Google Sheets behavior for Enter/F2/double-click,
    // and for type-to-edit the seeded character stays)
    const len = value.length;
    inputRef.current?.setSelectionRange(len, len);
    setLocalCursorPos(len);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update cursor position when it changes externally (e.g., cell reference inserted from canvas click)
  // Skip if autocomplete is active (it handles its own cursor positioning)
  useEffect(() => {
    if (
      value.startsWith("=") &&
      inputRef.current &&
      cursorPosition !== undefined &&
      suggestions.length === 0
    ) {
      // Only update if cursor position differs from local to avoid loops
      if (cursorPosition !== localCursorPos) {
        inputRef.current.setSelectionRange(cursorPosition, cursorPosition);
        inputRef.current.focus();
        setLocalCursorPos(cursorPosition);
      }
    }
  }, [value, cursorPosition, suggestions.length, localCursorPos]);

  // Report cursor position changes
  const handleSelectionChange = useCallback(() => {
    if (inputRef.current) {
      const pos = inputRef.current.selectionStart ?? 0;
      setLocalCursorPos(pos);
      onCursorChange?.(pos);
    }
  }, [onCursorChange]);

  // Handle autocomplete selection
  const handleSelectFunction = useCallback(
    (fn: FunctionDef) => {
      if (!autocompletePos) return;

      const before = value.substring(0, autocompletePos.start);
      const after = value.substring(
        autocompletePos.start + autocompletePos.name.length,
      );
      const newValue = before + fn.name + "(" + after;
      const newPos = autocompletePos.start + fn.name.length + 1;

      // Update local state first
      setLocalCursorPos(newPos);
      setSuggestions([]);

      // Then update parent
      onValueChange(newValue);
      onCursorChange?.(newPos);

      // Ensure focus returns to input after React re-renders
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      });
    },
    [autocompletePos, value, onValueChange, onCursorChange],
  );

  const commitValue = useCallback(() => {
    commitCellInput(row, col, value, sheetId);
  }, [row, col, value, sheetId]);

  const commitAndMove = useCallback(
    (deltaRow: number, deltaCol: number) => {
      commitValue();
      selection.commitMove(deltaRow, deltaCol);
      onClose();
    },
    [commitValue, onClose],
  );

  // Insert a newline at the cursor (Alt+Enter, like Google Sheets)
  const insertNewline = useCallback(() => {
    const pos = inputRef.current?.selectionStart ?? value.length;
    const newValue = value.substring(0, pos) + "\n" + value.substring(pos);
    onValueChange(newValue);
    const newPos = pos + 1;
    setLocalCursorPos(newPos);
    onCursorChange?.(newPos);
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(newPos, newPos);
    });
  }, [value, onValueChange, onCursorChange]);

  // F4 toggle absolute/relative reference (A1 -> $A$1 -> A$1 -> $A1 -> A1)
  const toggleAbsoluteReference = useCallback(() => {
    if (!value.startsWith("=")) return;

    const pos = localCursorPos;
    // Match cell references including $ markers
    const refRegex = /(\$?)([A-Z]+)(\$?)(\d+)/gi;
    let match;
    let foundRef: {
      start: number;
      end: number;
      col$: boolean;
      col: string;
      row$: boolean;
      row: string;
    } | null = null;

    while ((match = refRegex.exec(value)) !== null) {
      // Check if cursor is within or immediately after this reference
      if (pos >= match.index && pos <= match.index + match[0].length) {
        foundRef = {
          start: match.index,
          end: match.index + match[0].length,
          col$: match[1] === "$",
          col: match[2],
          row$: match[3] === "$",
          row: match[4],
        };
        break;
      }
    }

    if (!foundRef) return;

    // Cycle through: relative -> both absolute -> row absolute -> col absolute -> relative
    let newRef: string;
    if (!foundRef.col$ && !foundRef.row$) {
      // A1 -> $A$1
      newRef = `$${foundRef.col}$${foundRef.row}`;
    } else if (foundRef.col$ && foundRef.row$) {
      // $A$1 -> A$1
      newRef = `${foundRef.col}$${foundRef.row}`;
    } else if (!foundRef.col$ && foundRef.row$) {
      // A$1 -> $A1
      newRef = `$${foundRef.col}${foundRef.row}`;
    } else {
      // $A1 -> A1
      newRef = `${foundRef.col}${foundRef.row}`;
    }

    const newValue =
      value.substring(0, foundRef.start) +
      newRef +
      value.substring(foundRef.end);
    onValueChange(newValue);

    // Keep cursor at the end of the reference
    const newCursorPos = foundRef.start + newRef.length;
    setLocalCursorPos(newCursorPos);
    if (onCursorChange) onCursorChange(newCursorPos);

    // Update input cursor position after state update
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  }, [value, localCursorPos, onValueChange, onCursorChange]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // F4 toggles absolute/relative reference
      if (e.key === "F4") {
        e.preventDefault();
        toggleAbsoluteReference();
        return;
      }

      // Handle autocomplete navigation
      if (suggestions.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setSelectedIndex((prev) =>
            Math.min(prev + 1, suggestions.length - 1),
          );
          return;
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setSelectedIndex((prev) => Math.max(prev - 1, 0));
          return;
        } else if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
          e.preventDefault();
          handleSelectFunction(suggestions[selectedIndex]);
          return;
        } else if (e.key === "Escape") {
          e.preventDefault();
          setSuggestions([]);
          return;
        }
      }

      // Arrow keys: reference selection in formulas, commit-and-move in quick mode
      const arrows: Record<string, [number, number]> = {
        ArrowUp: [-1, 0],
        ArrowDown: [1, 0],
        ArrowLeft: [0, -1],
        ArrowRight: [0, 1],
      };
      if (arrows[e.key] && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const [dr, dc] = arrows[e.key];

        if (value.startsWith("=") && onRefNav) {
          // Select a grid reference when the caret sits where one can go
          const beforeCursor = value.substring(0, localCursorPos);
          const eligible =
            isRefNavActive || REF_INSERTION_POINT.test(beforeCursor);
          if (eligible && onRefNav(dr, dc, e.shiftKey)) {
            e.preventDefault();
            return;
          }
        }

        if (quickEdit && !e.shiftKey) {
          // Typing mode: an arrow key confirms the entry and moves on
          e.preventDefault();
          commitAndMove(dr, dc);
          return;
        }
        // Full edit mode: let the arrow move the text caret
      }

      if (e.key === "Enter") {
        if (e.altKey) {
          // Alt+Enter inserts a line break
          e.preventDefault();
          insertNewline();
          return;
        }
        e.preventDefault();
        if (e.metaKey || e.ctrlKey) {
          // Ctrl+Enter commits and stays on the cell
          commitValue();
          onClose();
        } else {
          // Enter moves down, Shift+Enter moves up
          commitAndMove(e.shiftKey ? -1 : 1, 0);
        }
      } else if (e.key === "Tab") {
        e.preventDefault();
        commitAndMove(0, e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setSuggestions([]);
        setParamHint(null);
        // If selecting a range, cancel it instead of closing editor
        if (isSelectingRange && onCancelRangeSelect) {
          onCancelRangeSelect();
        } else {
          onClose();
        }
      }
    },
    [
      commitValue,
      commitAndMove,
      insertNewline,
      onClose,
      suggestions,
      selectedIndex,
      handleSelectFunction,
      isSelectingRange,
      onCancelRangeSelect,
      toggleAbsoluteReference,
      value,
      localCursorPos,
      onRefNav,
      isRefNavActive,
      quickEdit,
    ],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const text = e.clipboardData.getData("text");

      // Check if pasted content has tabs or multiple lines
      if (text.includes("\t") || text.includes("\n")) {
        e.preventDefault();

        const rows = text.split(/\r?\n/);
        let maxRow = row;
        let maxCol = col;
        rows.forEach((rowText, rIdx) => {
          if (rowText.trim() === "" && rIdx === rows.length - 1) return;
          maxRow = Math.max(maxRow, row + rIdx);
          maxCol = Math.max(maxCol, col + rowText.split("\t").length - 1);
        });

        const range = {
          start: { row, col },
          end: { row: maxRow, col: maxCol },
        };
        history.startCapture(range);

        rows.forEach((rowText, rIdx) => {
          if (rowText.trim() === "" && rIdx === rows.length - 1) return; // Skip trailing empty row
          const cols = rowText.split("\t");
          cols.forEach((cellValue, cIdx) => {
            const trimmed = cellValue.trim();
            if (trimmed !== "") {
              applyCellData(row + rIdx, col + cIdx, parseUserInput(trimmed));
            }
          });
        });

        history.endCapture(range);
        onClose();
      }
      // If no tabs/newlines, let default paste behavior work (paste into current cell)
    },
    [row, col, onClose],
  );

  const handleBlur = useCallback(
    (e: React.FocusEvent) => {
      const relatedTarget = e.relatedTarget as HTMLElement;

      // Don't commit if clicking on interactive elements
      if (
        relatedTarget?.closest(".canvas-grid-container") ||
        relatedTarget?.closest(".formula-autocomplete") ||
        relatedTarget?.closest(".parameter-hint") ||
        relatedTarget?.closest(".cell-editor-container")
      ) {
        return;
      }

      // When editing a formula, use a small delay to allow cell click events to fire first
      // This handles the case where canvas (non-focusable) is clicked
      if (value.startsWith("=")) {
        setTimeout(() => {
          // Check if the input is still blurred (user didn't click back)
          if (document.activeElement !== inputRef.current) {
            // Check if focus went somewhere else meaningful
            const active = document.activeElement as HTMLElement;
            if (
              !active?.closest(".canvas-grid-container") &&
              !active?.closest(".formula-bar") &&
              !active?.closest(".formula-autocomplete") &&
              !active?.closest(".cell-editor-container")
            ) {
              commitValue();
              onClose();
            }
          }
        }, 150); // Slightly longer delay for smoother UX
        return;
      }
      commitValue();
      onClose();
    },
    [commitValue, onClose, value],
  );

  const cell = store.getCell(row, col);
  const containerRef = useRef<HTMLDivElement>(null);
  const fontWeight = cell?.format?.bold ? "bold" : "normal";
  const fontStyle = cell?.format?.italic ? "italic" : "normal";

  // Like Google Sheets: start at the cell's size, grow to the right with the
  // text up to the edge of the grid, then wrap and grow downwards.
  const [maxWidth, setMaxWidth] = useState(Number.POSITIVE_INFINITY);
  useLayoutEffect(() => {
    const parent = containerRef.current?.parentElement;
    if (parent) setMaxWidth(parent.clientWidth - cellX - 8);
  }, [cellX]);
  const font = `${fontStyle} ${fontWeight} ${DEFAULT_FONT_SIZE}px ${DEFAULT_FONT_FAMILY}`;
  const textWidth = measureTextWidth(value, font) + EDITOR_CHROME_X + 8;
  const editorWidth = Math.max(
    cellWidth,
    Math.min(Math.ceil(textWidth), Math.max(maxWidth, cellWidth)),
  );

  const [editorHeight, setEditorHeight] = useState(cellHeight);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "0px";
    const next = Math.max(cellHeight, input.scrollHeight + 4);
    input.style.height = "100%";
    setEditorHeight(next);
  }, [value, editorWidth, cellHeight]);

  return (
    <div
      ref={containerRef}
      className="cell-editor-container"
      style={{
        position: "absolute",
        left: cellX,
        top: cellY,
        width: editorWidth,
        height: editorHeight,
      }}
    >
      {/* Highlight layer (colored text visible) */}
      <div
        className="cell-editor-highlight"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          padding: EDITOR_PADDING,
          fontSize: DEFAULT_FONT_SIZE,
          fontFamily: DEFAULT_FONT_FAMILY,
          lineHeight: `${EDITOR_LINE_HEIGHT}px`,
          fontWeight,
          fontStyle,
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          pointerEvents: "none",
          color: "#000",
          backgroundColor: cell?.format?.backgroundColor || "#fff",
          border: "2px solid #1a73e8",
          borderRadius: "2px",
          boxSizing: "border-box",
        }}
      >
        {value.startsWith("=") ? (
          // Show formula with colored references and black text for the rest
          <>
            {(() => {
              if (formulaRefs.length === 0) {
                return <span>{value}</span>;
              }

              const parts: React.ReactNode[] = [];
              let lastIndex = 0;
              const sortedRefs = [...formulaRefs].sort(
                (a, b) => a.start - b.start,
              );

              for (const ref of sortedRefs) {
                if (ref.start > lastIndex) {
                  parts.push(
                    <span key={`text-${lastIndex}`}>
                      {value.substring(lastIndex, ref.start)}
                    </span>,
                  );
                }
                parts.push(
                  <span
                    key={`ref-${ref.start}`}
                    style={{ color: ref.color, fontWeight: 600 }}
                  >
                    {ref.text}
                  </span>,
                );
                lastIndex = ref.end;
              }

              if (lastIndex < value.length) {
                parts.push(
                  <span key={`text-${lastIndex}`}>
                    {value.substring(lastIndex)}
                  </span>,
                );
              }

              return parts;
            })()}
          </>
        ) : (
          <span>{value || " "}</span>
        )}
      </div>

      {/* Input layer (transparent text, captures input) */}
      <textarea
        ref={inputRef}
        className="cell-editor-input"
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          handleSelectionChange();
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={handleSelectionChange}
        onClick={handleSelectionChange}
        onSelect={handleSelectionChange}
        onPaste={handlePaste}
        onBlur={handleBlur}
        rows={1}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          padding: EDITOR_PADDING,
          fontSize: DEFAULT_FONT_SIZE,
          fontFamily: DEFAULT_FONT_FAMILY,
          lineHeight: `${EDITOR_LINE_HEIGHT}px`,
          fontWeight,
          fontStyle,
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          color: "transparent",
          caretColor: "#000",
          backgroundColor: "transparent",
          border: "2px solid transparent",
          borderRadius: "2px",
          outline: "none",
          resize: "none",
          boxSizing: "border-box",
        }}
      />
      {preview && (
        <div
          className={`cell-editor-preview ${isErrorValue(preview) ? "is-error" : ""}`}
          aria-live="polite"
        >
          {preview}
        </div>
      )}
      {/* Autocomplete dropdown */}
      {suggestions.length > 0 && (
        <FormulaAutocomplete
          suggestions={suggestions}
          selectedIndex={selectedIndex}
          onSelect={handleSelectFunction}
          onNavigate={(delta) =>
            setSelectedIndex((prev) =>
              Math.max(0, Math.min(suggestions.length - 1, prev + delta)),
            )
          }
          position={{ top: editorHeight + 4, left: 0 }}
        />
      )}
      {/* Parameter hints */}
      {paramHint && suggestions.length === 0 && (
        <ParameterHint
          fn={paramHint.fn}
          paramIndex={paramHint.paramIndex}
          position={{ top: editorHeight + 4, left: 0 }}
        />
      )}
    </div>
  );
}
