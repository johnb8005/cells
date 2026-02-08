import React, { useState, useEffect, useRef } from 'react';
import { store } from '../engine/store';
import { selection } from '../engine/selection';
import { cellAddressToString } from '../engine/types';
import './FormulaBar.css';

interface FormulaBarProps {
  editingValue: string;
  isEditing: boolean;
  onStartEdit: () => void;
  onValueChange: (value: string) => void;
  onCommit: () => void;
}

export function FormulaBar({
  editingValue,
  isEditing,
  onStartEdit,
  onValueChange,
  onCommit,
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

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      onCommit();
      e.preventDefault();
    } else if (e.key === 'Escape') {
      onCommit();
    }
  };

  return (
    <div className="formula-bar">
      <div className="formula-bar-address">{cellAddress}</div>
      <div className="formula-bar-fx">fx</div>
      <input
        ref={inputRef}
        className="formula-bar-input"
        value={displayValue}
        onChange={(e) => onValueChange(e.target.value)}
        onFocus={onStartEdit}
        onKeyDown={handleKeyDown}
        onBlur={onCommit}
      />
    </div>
  );
}
