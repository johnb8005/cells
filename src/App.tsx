import React, { useState, useCallback, useEffect } from 'react';
import { Toolbar } from './components/Toolbar';
import { FormulaBar } from './components/FormulaBar';
import { CanvasGrid } from './components/Grid/Canvas';
import { CellEditor } from './components/Grid/Editor';
import { SheetTabs } from './components/SheetTabs';
import { StatusBar } from './components/StatusBar';
import { Sidebar } from './components/Sidebar';
import { ChartPanel } from './charts/ChartPanel';
import { WelcomeModal } from './components/WelcomeModal';
import { store } from './engine/store';
import { selection } from './engine/selection';
import { formulaEngine } from './engine/formulas';
import { history } from './engine/history';
import { storage } from './engine/storage';
import { cellAddressToString, parseFormulaReferences, FormulaReference } from './engine/types';

const WELCOME_MODAL_KEY = 'eurosheets-welcome-dismissed';

export function App() {
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [scrollPos, setScrollPos] = useState({ x: 0, y: 0 });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showChartPanel, setShowChartPanel] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(() => {
    // Check if user has dismissed the welcome modal before
    return !localStorage.getItem(WELCOME_MODAL_KEY);
  });

  const handleWelcomeClose = useCallback(() => {
    setShowWelcomeModal(false);
  }, []);

  const handleWelcomeDontShowAgain = useCallback(() => {
    localStorage.setItem(WELCOME_MODAL_KEY, 'true');
  }, []);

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

        // Get workbook ID from URL
        const params = new URLSearchParams(window.location.search);
        const urlWorkbookId = params.get('id');

        if (urlWorkbookId) {
          // Try to load specific workbook by ID
          const loaded = await storage.load(urlWorkbookId);
          if (!loaded) {
            // Workbook not found, create new one with this ID
            store.createNewWorkbook(urlWorkbookId);
          }
        } else {
          // No URL ID - try to load any existing workbook
          const loaded = await storage.load();
          const currentWorkbook = store.getWorkbook();
          // Update URL with workbook ID
          if (currentWorkbook?.id) {
            const newUrl = `${window.location.pathname}?id=${currentWorkbook.id}`;
            window.history.replaceState({}, '', newUrl);
          }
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
      } else if (ctrlKey && e.key === 'c') {
        // Copy
        e.preventDefault();
        const range = selection.getEffectiveRange();
        const minRow = Math.min(range.start.row, range.end.row);
        const maxRow = Math.max(range.start.row, range.end.row);
        const minCol = Math.min(range.start.col, range.end.col);
        const maxCol = Math.max(range.start.col, range.end.col);

        const rows: string[] = [];
        for (let r = minRow; r <= maxRow; r++) {
          const cols: string[] = [];
          for (let c = minCol; c <= maxCol; c++) {
            const cell = store.getCell(r, c);
            const value = cell?.computedValue ?? cell?.value ?? '';
            cols.push(String(value));
          }
          rows.push(cols.join('\t'));
        }
        navigator.clipboard.writeText(rows.join('\n'));
      } else if (ctrlKey && e.key === 'v') {
        // Paste
        e.preventDefault();
        navigator.clipboard.readText().then(text => {
          const active = selection.getActiveCell();
          const rows = text.split('\n');
          rows.forEach((row, rIdx) => {
            const cols = row.split('\t');
            cols.forEach((value, cIdx) => {
              const trimmed = value.trim();
              if (trimmed !== '') {
                const num = Number(trimmed);
                if (!isNaN(num)) {
                  store.setCell(active.row + rIdx, active.col + cIdx, num);
                } else {
                  store.setCell(active.row + rIdx, active.col + cIdx, trimmed);
                }
              }
            });
          });
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%' }}>
      <Sidebar isOpen={sidebarOpen} onClose={() => {
        setSidebarOpen(false);
        setTimeout(() => window.dispatchEvent(new Event('resize')), 10);
      }} />
      <div className="app">
        <Toolbar
          onToggleSidebar={() => {
            setSidebarOpen(!sidebarOpen);
            // Trigger resize for canvas to recalculate
            setTimeout(() => window.dispatchEvent(new Event('resize')), 10);
          }}
          sidebarOpen={sidebarOpen}
          onOpenCharts={() => setShowChartPanel(true)}
        />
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
        <StatusBar />
      </div>
      {showChartPanel && (
        <ChartPanel onClose={() => setShowChartPanel(false)} />
      )}
      {showWelcomeModal && (
        <WelcomeModal
          onClose={handleWelcomeClose}
          onDontShowAgain={handleWelcomeDontShowAgain}
        />
      )}
    </div>
  );
}

export default App;
