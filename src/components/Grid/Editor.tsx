import React, { useRef, useEffect, useCallback, useState } from 'react';
import { store } from '../../engine/store';
import { selection } from '../../engine/selection';
import { formulaEngine } from '../../engine/formulas';
import { history } from '../../engine/history';
import { DEFAULT_FONT_SIZE, DEFAULT_FONT_FAMILY, FormulaReference } from '../../engine/types';
import { getFunctionSuggestions, extractFunctionAtCursor, findCurrentFunction, FunctionDef } from '../../engine/functions';
import { FormulaAutocomplete, ParameterHint } from '../FormulaAutocomplete';
import './Editor.css';

const HEADER_HEIGHT = 24;
const HEADER_WIDTH = 50;

interface CellEditorProps {
  row: number;
  col: number;
  scrollX: number;
  scrollY: number;
  onClose: () => void;
  onValueChange: (value: string) => void;
  onCursorChange?: (position: number) => void;
  onCancelRangeSelect?: () => void;
  value: string;
  cursorPosition?: number;
  formulaRefs?: FormulaReference[];
  isSelectingRange?: boolean;
}

export function CellEditor({
  row,
  col,
  scrollX,
  scrollY,
  onClose,
  onValueChange,
  onCursorChange,
  onCancelRangeSelect,
  value,
  cursorPosition,
  formulaRefs = [],
  isSelectingRange = false,
}: CellEditorProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<FunctionDef[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [autocompletePos, setAutocompletePos] = useState<{ start: number; name: string } | null>(null);
  const [localCursorPos, setLocalCursorPos] = useState(value.length);

  // Parameter hint state
  const [paramHint, setParamHint] = useState<{ fn: FunctionDef; paramIndex: number } | null>(null);

  // Update autocomplete when value or cursor changes
  useEffect(() => {
    if (!value.startsWith('=')) {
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
    // Only select if it's not a formula (so user can continue typing formula)
    if (!value.startsWith('=')) {
      inputRef.current?.select();
    } else {
      // Move cursor to end for formulas
      const len = value.length;
      inputRef.current?.setSelectionRange(len, len);
    }
  }, []);

  // Update cursor position when it changes externally (e.g., cell reference inserted from canvas click)
  // Skip if autocomplete is active (it handles its own cursor positioning)
  useEffect(() => {
    if (value.startsWith('=') && inputRef.current && cursorPosition !== undefined && suggestions.length === 0) {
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
  const handleSelectFunction = useCallback((fn: FunctionDef) => {
    if (!autocompletePos) return;

    const before = value.substring(0, autocompletePos.start);
    const after = value.substring(autocompletePos.start + autocompletePos.name.length);
    const newValue = before + fn.name + '(' + after;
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
  }, [autocompletePos, value, onValueChange, onCursorChange]);

  // Auto-close unbalanced parentheses in formulas (like Google Sheets)
  const autoCloseParens = useCallback((formula: string): string => {
    if (!formula.startsWith('=')) return formula;

    let openCount = 0;
    for (const char of formula) {
      if (char === '(') openCount++;
      if (char === ')') openCount--;
    }

    // Add missing closing parens
    if (openCount > 0) {
      return formula + ')'.repeat(openCount);
    }
    return formula;
  }, []);

  const commitValue = useCallback(() => {
    const range = { start: { row, col }, end: { row, col } };
    history.startCapture(range);

    let trimmed = value.trim();
    if (trimmed === '') {
      store.clearCell(row, col);
    } else if (trimmed.startsWith('=')) {
      // Auto-close parentheses before committing
      trimmed = autoCloseParens(trimmed);
      formulaEngine.setCellValue(row, col, trimmed);
      const computed = formulaEngine.getComputedValue(row, col);
      store.setCellWithComputed(row, col, null, trimmed, computed);
    } else {
      const num = Number(trimmed);
      if (!isNaN(num) && trimmed !== '') {
        store.setCell(row, col, num);
        formulaEngine.setCellValue(row, col, num);
      } else {
        store.setCell(row, col, trimmed);
        formulaEngine.setCellValue(row, col, trimmed);
      }
    }

    history.endCapture(range);
  }, [row, col, value, autoCloseParens]);

  // F4 toggle absolute/relative reference (A1 -> $A$1 -> A$1 -> $A1 -> A1)
  const toggleAbsoluteReference = useCallback(() => {
    if (!value.startsWith('=')) return;

    const pos = localCursorPos;
    // Match cell references including $ markers
    const refRegex = /(\$?)([A-Z]+)(\$?)(\d+)/gi;
    let match;
    let foundRef: { start: number; end: number; col$: boolean; col: string; row$: boolean; row: string } | null = null;

    while ((match = refRegex.exec(value)) !== null) {
      // Check if cursor is within or immediately after this reference
      if (pos >= match.index && pos <= match.index + match[0].length) {
        foundRef = {
          start: match.index,
          end: match.index + match[0].length,
          col$: match[1] === '$',
          col: match[2],
          row$: match[3] === '$',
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

    const newValue = value.substring(0, foundRef.start) + newRef + value.substring(foundRef.end);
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
      if (e.key === 'F4') {
        e.preventDefault();
        toggleAbsoluteReference();
        return;
      }

      // Handle autocomplete navigation
      if (suggestions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex(prev => Math.min(prev + 1, suggestions.length - 1));
          return;
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex(prev => Math.max(prev - 1, 0));
          return;
        } else if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          handleSelectFunction(suggestions[selectedIndex]);
          return;
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setSuggestions([]);
          return;
        }
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commitValue();
        selection.moveActiveCell(1, 0);
        onClose();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitValue();
        selection.moveActiveCell(0, e.shiftKey ? -1 : 1);
        onClose();
      } else if (e.key === 'Escape') {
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
    [commitValue, onClose, suggestions, selectedIndex, handleSelectFunction, isSelectingRange, onCancelRangeSelect, toggleAbsoluteReference]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const text = e.clipboardData.getData('text');

      // Check if pasted content has tabs or multiple lines
      if (text.includes('\t') || text.includes('\n')) {
        e.preventDefault();

        const rows = text.split(/\r?\n/);
        rows.forEach((rowText, rIdx) => {
          if (rowText.trim() === '' && rIdx === rows.length - 1) return; // Skip trailing empty row
          const cols = rowText.split('\t');
          cols.forEach((cellValue, cIdx) => {
            const trimmed = cellValue.trim();
            if (trimmed !== '') {
              const targetRow = row + rIdx;
              const targetCol = col + cIdx;
              const num = Number(trimmed);
              if (!isNaN(num) && trimmed !== '') {
                store.setCell(targetRow, targetCol, num);
                formulaEngine.setCellValue(targetRow, targetCol, num);
              } else {
                store.setCell(targetRow, targetCol, trimmed);
                formulaEngine.setCellValue(targetRow, targetCol, trimmed);
              }
            }
          });
        });

        onClose();
      }
      // If no tabs/newlines, let default paste behavior work (paste into current cell)
    },
    [row, col, onClose]
  );

  const handleBlur = useCallback((e: React.FocusEvent) => {
    const relatedTarget = e.relatedTarget as HTMLElement;

    // Don't commit if clicking on interactive elements
    if (relatedTarget?.closest('.canvas-grid-container') ||
        relatedTarget?.closest('.formula-autocomplete') ||
        relatedTarget?.closest('.parameter-hint') ||
        relatedTarget?.closest('.cell-editor-container')) {
      return;
    }

    // When editing a formula, use a small delay to allow cell click events to fire first
    // This handles the case where canvas (non-focusable) is clicked
    if (value.startsWith('=')) {
      setTimeout(() => {
        // Check if the input is still blurred (user didn't click back)
        if (document.activeElement !== inputRef.current) {
          // Check if focus went somewhere else meaningful
          const active = document.activeElement as HTMLElement;
          if (!active?.closest('.canvas-grid-container') &&
              !active?.closest('.formula-bar') &&
              !active?.closest('.formula-autocomplete') &&
              !active?.closest('.cell-editor-container')) {
            commitValue();
            onClose();
          }
        }
      }, 150); // Slightly longer delay for smoother UX
      return;
    }
    commitValue();
    onClose();
  }, [commitValue, onClose, value]);

  const cell = store.getCell(row, col);

  // Build highlighted text with colored references
  const renderHighlightedFormula = () => {
    if (!value.startsWith('=') || formulaRefs.length === 0) {
      return <span style={{ color: 'transparent' }}>{value || '\u00A0'}</span>;
    }

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;

    // Sort refs by start position
    const sortedRefs = [...formulaRefs].sort((a, b) => a.start - b.start);

    for (const ref of sortedRefs) {
      // Add text before this reference
      if (ref.start > lastIndex) {
        parts.push(
          <span key={`text-${lastIndex}`} style={{ color: 'transparent' }}>
            {value.substring(lastIndex, ref.start)}
          </span>
        );
      }
      // Add the colored reference
      parts.push(
        <span key={`ref-${ref.start}`} style={{ color: ref.color, fontWeight: 600 }}>
          {ref.text}
        </span>
      );
      lastIndex = ref.end;
    }

    // Add remaining text
    if (lastIndex < value.length) {
      parts.push(
        <span key={`text-${lastIndex}`} style={{ color: 'transparent' }}>
          {value.substring(lastIndex)}
        </span>
      );
    }

    return parts;
  };

  const editorWidth = Math.max(cellWidth, 200);

  return (
    <div
      className="cell-editor-container"
      style={{
        position: 'absolute',
        left: cellX,
        top: cellY,
        width: editorWidth,
        minHeight: cellHeight,
      }}
    >
      {/* Highlight layer (colored text visible) */}
      <div
        className="cell-editor-highlight"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          padding: '4px 6px',
          fontSize: DEFAULT_FONT_SIZE,
          fontFamily: DEFAULT_FONT_FAMILY,
          fontWeight: cell?.format?.bold ? 'bold' : 'normal',
          fontStyle: cell?.format?.italic ? 'italic' : 'normal',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
          pointerEvents: 'none',
          color: '#000',
          backgroundColor: cell?.format?.backgroundColor || '#fff',
          border: '2px solid #1a73e8',
          borderRadius: '2px',
          boxSizing: 'border-box',
        }}
      >
        {value.startsWith('=') ? (
          // Show formula with colored references and black text for the rest
          <>
            {(() => {
              if (formulaRefs.length === 0) {
                return <span>{value}</span>;
              }

              const parts: React.ReactNode[] = [];
              let lastIndex = 0;
              const sortedRefs = [...formulaRefs].sort((a, b) => a.start - b.start);

              for (const ref of sortedRefs) {
                if (ref.start > lastIndex) {
                  parts.push(
                    <span key={`text-${lastIndex}`}>
                      {value.substring(lastIndex, ref.start)}
                    </span>
                  );
                }
                parts.push(
                  <span key={`ref-${ref.start}`} style={{ color: ref.color, fontWeight: 600 }}>
                    {ref.text}
                  </span>
                );
                lastIndex = ref.end;
              }

              if (lastIndex < value.length) {
                parts.push(
                  <span key={`text-${lastIndex}`}>
                    {value.substring(lastIndex)}
                  </span>
                );
              }

              return parts;
            })()}
          </>
        ) : (
          <span>{value || '\u00A0'}</span>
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
        style={{
          position: 'relative',
          width: '100%',
          minHeight: cellHeight,
          padding: '4px 6px',
          fontSize: DEFAULT_FONT_SIZE,
          fontFamily: DEFAULT_FONT_FAMILY,
          fontWeight: cell?.format?.bold ? 'bold' : 'normal',
          fontStyle: cell?.format?.italic ? 'italic' : 'normal',
          color: 'transparent',
          caretColor: '#000',
          backgroundColor: 'transparent',
          border: '2px solid transparent',
          borderRadius: '2px',
          outline: 'none',
          resize: 'none',
          boxSizing: 'border-box',
        }}
      />
      {/* Autocomplete dropdown */}
      {suggestions.length > 0 && (
        <FormulaAutocomplete
          suggestions={suggestions}
          selectedIndex={selectedIndex}
          onSelect={handleSelectFunction}
          onNavigate={(delta) => setSelectedIndex(prev => Math.max(0, Math.min(suggestions.length - 1, prev + delta)))}
          position={{ top: cellHeight + 4, left: 0 }}
        />
      )}
      {/* Parameter hints */}
      {paramHint && suggestions.length === 0 && (
        <ParameterHint
          fn={paramHint.fn}
          paramIndex={paramHint.paramIndex}
          position={{ top: cellHeight + 4, left: 0 }}
        />
      )}
    </div>
  );
}
