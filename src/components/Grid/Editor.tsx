import React, { useRef, useEffect, useCallback } from 'react';
import { store } from '../../engine/store';
import { selection } from '../../engine/selection';
import { formulaEngine } from '../../engine/formulas';
import { history } from '../../engine/history';
import { DEFAULT_FONT_SIZE, DEFAULT_FONT_FAMILY, FormulaReference } from '../../engine/types';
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
  value: string;
  cursorPosition?: number;
  formulaRefs?: FormulaReference[];
}

export function CellEditor({
  row,
  col,
  scrollX,
  scrollY,
  onClose,
  onValueChange,
  onCursorChange,
  value,
  cursorPosition,
  formulaRefs = [],
}: CellEditorProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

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

  // Update cursor position when it changes externally (e.g., cell reference inserted)
  useEffect(() => {
    if (value.startsWith('=') && inputRef.current && cursorPosition !== undefined) {
      inputRef.current.setSelectionRange(cursorPosition, cursorPosition);
      inputRef.current.focus();
    }
  }, [value, cursorPosition]);

  // Report cursor position changes
  const handleSelectionChange = useCallback(() => {
    if (inputRef.current && onCursorChange) {
      const pos = inputRef.current.selectionStart ?? 0;
      onCursorChange(pos);
    }
  }, [onCursorChange]);

  const commitValue = useCallback(() => {
    const range = { start: { row, col }, end: { row, col } };
    history.startCapture(range);

    const trimmed = value.trim();
    if (trimmed === '') {
      store.clearCell(row, col);
    } else if (trimmed.startsWith('=')) {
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
  }, [row, col, value]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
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
        onClose();
      }
    },
    [commitValue, onClose]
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
    // Don't commit if clicking on the grid (for formula cell picking)
    const relatedTarget = e.relatedTarget as HTMLElement;
    if (relatedTarget?.closest('.canvas-grid-container')) {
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
          if (!active?.closest('.canvas-grid-container') && !active?.closest('.formula-bar')) {
            commitValue();
            onClose();
          }
        }
      }, 100);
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
    </div>
  );
}
