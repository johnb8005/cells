import React, { useState, useEffect, useRef, useCallback } from 'react';
import { store } from '../engine/store';
import { selection } from '../engine/selection';
import { cellAddressToString, FormulaReference } from '../engine/types';
import './FormulaBar.css';

interface FormulaBarProps {
  editingValue: string;
  isEditing: boolean;
  onStartEdit: () => void;
  onValueChange: (value: string) => void;
  onCursorChange?: (position: number) => void;
  onCommit: () => void;
  formulaRefs?: FormulaReference[];
}

export function FormulaBar({
  editingValue,
  isEditing,
  onStartEdit,
  onValueChange,
  onCursorChange,
  onCommit,
  formulaRefs = [],
}: FormulaBarProps) {
  const [, forceUpdate] = useState({});
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = selection.subscribe(() => forceUpdate({}));
    return unsub;
  }, []);

  const activeCell = selection.getActiveCell();
  const cell = store.getCell(activeCell.row, activeCell.col);
  const displayValue = isEditing
    ? editingValue
    : cell?.formula || String(cell?.value ?? '');

  const cellAddress = cellAddressToString(activeCell.row, activeCell.col);
  const isFormula = displayValue.startsWith('=');

  // Report cursor position changes
  const handleSelectionChange = useCallback(() => {
    if (inputRef.current && onCursorChange) {
      const pos = inputRef.current.selectionStart ?? 0;
      onCursorChange(pos);
    }
  }, [onCursorChange]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      onCommit();
      e.preventDefault();
    } else if (e.key === 'Escape') {
      onCommit();
    }
  };

  // Render formula with colored references
  const renderHighlightedFormula = () => {
    if (!isFormula || formulaRefs.length === 0) {
      return <span>{displayValue || '\u00A0'}</span>;
    }

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    const sortedRefs = [...formulaRefs].sort((a, b) => a.start - b.start);

    for (const ref of sortedRefs) {
      if (ref.start > lastIndex) {
        parts.push(
          <span key={`text-${lastIndex}`}>
            {displayValue.substring(lastIndex, ref.start)}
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

    if (lastIndex < displayValue.length) {
      parts.push(
        <span key={`text-${lastIndex}`}>
          {displayValue.substring(lastIndex)}
        </span>
      );
    }

    return parts;
  };

  return (
    <div className="formula-bar">
      <div className={`formula-bar-address ${isEditing && isFormula ? 'formula-mode' : ''}`}>
        {cellAddress}
      </div>
      <div className={`formula-bar-fx ${isEditing && isFormula ? 'formula-mode' : ''}`}>fx</div>
      <div className="formula-bar-input-wrapper">
        {/* Highlight layer for colored references */}
        <div className="formula-bar-highlight">
          {renderHighlightedFormula()}
        </div>
        {/* Actual input */}
        <input
          ref={inputRef}
          className={`formula-bar-input ${isFormula ? 'has-highlights' : ''}`}
          value={displayValue}
          onChange={(e) => {
            onValueChange(e.target.value);
            handleSelectionChange();
          }}
          onFocus={onStartEdit}
          onKeyDown={handleKeyDown}
          onKeyUp={handleSelectionChange}
          onClick={handleSelectionChange}
          onSelect={handleSelectionChange}
          onBlur={onCommit}
        />
      </div>
    </div>
  );
}
