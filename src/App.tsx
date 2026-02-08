import React, { useState, useCallback, useEffect } from 'react';
import { Toolbar } from './components/Toolbar';
import { FormulaBar } from './components/FormulaBar';
import { CanvasGrid } from './components/Grid/Canvas';
import { CellEditor } from './components/Grid/Editor';
import { SheetTabs } from './components/SheetTabs';
import { store } from './engine/store';
import { selection } from './engine/selection';
import { formulaEngine } from './engine/formulas';
import { history } from './engine/history';
import { storage } from './engine/storage';
import { cellAddressToString, parseFormulaReferences, FormulaReference } from './engine/types';

export function App() {
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [scrollPos, setScrollPos] = useState({ x: 0, y: 0 });

  // Check if currently editing a formula
  const isEditingFormula = editingCell !== null && editingValue.startsWith('=');

  // Parse formula references for highlighting
  const formulaRefs = isEditingFormula ? parseFormulaReferences(editingValue) : [];

  const handleCellEdit = useCallback((row: number, col: number) => {
    const cell = store.getCell(row, col);
    setEditingValue(cell?.formula || String(cell?.value ?? ''));
    setEditingCell({ row, col });
  }, []);

  const handleEditorClose = useCallback(() => {
    setEditingCell(null);
  }, []);

  const handleSelectionChange = useCallback(() => {
    // Could update formula bar here if needed
  }, []);

  // Handle clicking a cell while editing a formula - insert cell reference
  const handleCellClick = useCallback((row: number, col: number) => {
    if (isEditingFormula) {
      const ref = cellAddressToString(row, col);
      setEditingValue(prev => prev + ref);
    }
  }, [isEditingFormula]);

  const handleFormulaBarStartEdit = useCallback(() => {
    const active = selection.getActiveCell();
    if (!editingCell) {
      setEditingCell(active);
      const cell = store.getCell(active.row, active.col);
      setEditingValue(cell?.formula || String(cell?.value ?? ''));
    }
  }, [editingCell]);

  const handleFormulaBarValueChange = useCallback((value: string) => {
    setEditingValue(value);
  }, []);

  const handleFormulaBarCommit = useCallback(() => {
    if (editingCell) {
      const { row, col } = editingCell;
      const trimmed = editingValue.trim();

      const range = { start: { row, col }, end: { row, col } };
      history.startCapture(range);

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
    }
    setEditingCell(null);
  }, [editingCell, editingValue]);

  // Initialize storage engine and handle URL params
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let saveTimeout: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      try {
        await storage.initialize();
        await storage.load();

        // Get workbook ID from URL or use current workbook's ID
        const params = new URLSearchParams(window.location.search);
        const urlWorkbookId = params.get('id');
        const currentWorkbook = store.getWorkbook();

        // Update URL with workbook ID if not present
        if (!urlWorkbookId && currentWorkbook?.id) {
          const newUrl = `${window.location.pathname}?id=${currentWorkbook.id}`;
          window.history.replaceState({}, '', newUrl);
        }

        // Save on every change (debounced to avoid too many writes)
        unsubscribe = store.subscribe(() => {
          if (saveTimeout) clearTimeout(saveTimeout);
          saveTimeout = setTimeout(() => storage.save(), 500);
        });
      } catch (err) {
        console.error('Failed to initialize storage:', err);
      }
    })();

    return () => {
      if (unsubscribe) unsubscribe();
      if (saveTimeout) clearTimeout(saveTimeout);
    };
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const ctrlKey = isMac ? e.metaKey : e.ctrlKey;

      if (ctrlKey && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        history.undo();
      } else if (ctrlKey && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        history.redo();
      } else if (ctrlKey && e.key === 'b') {
        e.preventDefault();
        const cell = store.getCell(selection.getActiveCell().row, selection.getActiveCell().col);
        store.setRangeFormat(selection.getEffectiveRange(), { bold: !cell?.format?.bold });
      } else if (ctrlKey && e.key === 'i') {
        e.preventDefault();
        const cell = store.getCell(selection.getActiveCell().row, selection.getActiveCell().col);
        store.setRangeFormat(selection.getEffectiveRange(), { italic: !cell?.format?.italic });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="app">
      <Toolbar />
      <FormulaBar
        editingValue={editingValue}
        isEditing={editingCell !== null}
        onStartEdit={handleFormulaBarStartEdit}
        onValueChange={handleFormulaBarValueChange}
        onCommit={handleFormulaBarCommit}
      />
      <div className="grid-wrapper">
        <CanvasGrid
          onCellEdit={handleCellEdit}
          onSelectionChange={handleSelectionChange}
          onCellClick={handleCellClick}
          isEditingFormula={isEditingFormula}
          formulaRefs={formulaRefs}
        />
        {editingCell && (
          <CellEditor
            row={editingCell.row}
            col={editingCell.col}
            scrollX={scrollPos.x}
            scrollY={scrollPos.y}
            onClose={handleEditorClose}
            onValueChange={setEditingValue}
            value={editingValue}
            formulaRefs={formulaRefs}
          />
        )}
      </div>
      <SheetTabs />
    </div>
  );
}

export default App;
