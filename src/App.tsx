import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Toolbar } from './components/Toolbar';
import { FormulaBar } from './components/FormulaBar';
import { CanvasGrid } from './components/Grid/Canvas';
import { CellEditor } from './components/Grid/Editor';
import { SheetTabs } from './components/SheetTabs';
import { StatusBar } from './components/StatusBar';
import { Sidebar } from './components/Sidebar';
import { CloudSidebar } from './components/cloud/CloudSidebar';
import { LoginModal } from './components/auth/LoginModal';
import { ChartPanel } from './charts/ChartPanel';
import { WelcomeModal } from './components/WelcomeModal';
import { store } from './engine/store';
import { selection } from './engine/selection';
import { formulaEngine } from './engine/formulas';
import { history } from './engine/history';
import { storage } from './engine/storage';
import { cloudStore } from './cloud/cloudStore';
import { CloudFile } from './cloud/types';
import { cellAddressToString, parseFormulaReferences, FormulaReference, colToLetter } from './engine/types';

// CSS imports for Sheets app
import './components/Toolbar.css';
import './components/FormulaBar.css';
import './components/SheetTabs.css';
import './components/Grid/Canvas.css';
import './components/Grid/Editor.css';
import './components/WelcomeModal.css';

const WELCOME_MODAL_KEY = 'eurosheets-welcome-dismissed';

export function App() {
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [scrollPos, setScrollPos] = useState({ x: 0, y: 0 });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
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

  // Handle opening a file from cloud storage
  const handleOpenCloudFile = useCallback((file: CloudFile) => {
    // For now, just update URL and reload
    // In production, this would load from actual cloud storage
    const newUrl = `${window.location.pathname}?id=${file.id}`;
    window.location.href = newUrl;
  }, []);

  // Get current workbook info for cloud save
  const currentWorkbookId = store.getWorkbook().id;
  const currentWorkbookName = store.getActiveSheet().name;

  // Track formula range selection (for drag-to-select)
  const [formulaSelectingRange, setFormulaSelectingRange] = useState<{
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null>(null);

  // Track the last inserted reference position for replacement
  const [lastRefInsertPos, setLastRefInsertPos] = useState<{ start: number; end: number } | null>(null);

  // Track cursor position for inserting cell references at the right place
  // Use both state (for passing to children) and ref (for immediate access in callbacks)
  const [cursorPosition, setCursorPosition] = useState<number>(0);
  const cursorPosRef = useRef<number>(0);

  // Update both state and ref when cursor changes
  const updateCursorPosition = useCallback((pos: number) => {
    cursorPosRef.current = pos;
    setCursorPosition(pos);
  }, []);

  // Check if currently editing a formula
  const isEditingFormula = editingCell !== null && editingValue.startsWith('=');

  // Parse formula references for highlighting
  const formulaRefs = isEditingFormula ? parseFormulaReferences(editingValue) : [];

  const handleCellEdit = useCallback((row: number, col: number) => {
    const cell = store.getCell(row, col);
    const value = cell?.formula || String(cell?.value ?? '');
    setEditingValue(value);
    setEditingCell({ row, col });
    updateCursorPosition(value.length); // Start cursor at end
    setLastRefInsertPos(null); // Reset insert position tracking
  }, [updateCursorPosition]);

  const handleEditorClose = useCallback(() => {
    setEditingCell(null);
  }, []);

  const handleSelectionChange = useCallback(() => {
    // Could update formula bar here if needed
  }, []);

  // Build a range string like "A1:B5" or just "A1" if single cell
  const buildRangeString = useCallback((startRow: number, startCol: number, endRow: number, endCol: number): string => {
    const minRow = Math.min(startRow, endRow);
    const maxRow = Math.max(startRow, endRow);
    const minCol = Math.min(startCol, endCol);
    const maxCol = Math.max(startCol, endCol);

    if (minRow === maxRow && minCol === maxCol) {
      return cellAddressToString(minRow, minCol);
    }
    return `${cellAddressToString(minRow, minCol)}:${cellAddressToString(maxRow, maxCol)}`;
  }, []);

  // Check if character at position is an operator or delimiter where cell ref can be inserted
  const isInsertionPoint = useCallback((formula: string, pos: number): boolean => {
    if (pos === 0) return false;
    const charBefore = formula[pos - 1];
    return /[=+\-*\/(<>,^&: ]/.test(charBefore);
  }, []);

  // Find if cursor is inside an existing cell reference and return its bounds
  const findReferenceAtCursor = useCallback((formula: string, pos: number): { start: number; end: number } | null => {
    // Match cell references like A1, B2, AA10, or ranges like A1:B5
    const regex = /([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?/gi;
    let match;
    while ((match = regex.exec(formula)) !== null) {
      if (pos >= match.index && pos <= match.index + match[0].length) {
        return { start: match.index, end: match.index + match[0].length };
      }
    }
    return null;
  }, []);

  // Handle clicking a cell while editing a formula - insert cell reference
  const handleCellClick = useCallback((row: number, col: number, shiftKey?: boolean) => {
    if (isEditingFormula) {
      // Shift+click extends the current range instead of starting a new one
      if (shiftKey && lastRefInsertPos && formulaSelectingRange) {
        // Extend the current range to include the new cell
        const newStartRow = Math.min(formulaSelectingRange.startRow, row);
        const newEndRow = Math.max(formulaSelectingRange.startRow, row);
        const newStartCol = Math.min(formulaSelectingRange.startCol, col);
        const newEndCol = Math.max(formulaSelectingRange.startCol, col);

        const rangeStr = buildRangeString(newStartRow, newStartCol, newEndRow, newEndCol);
        setEditingValue(prev =>
          prev.substring(0, lastRefInsertPos.start) + rangeStr + prev.substring(lastRefInsertPos.end)
        );
        setLastRefInsertPos(prev => prev ? { start: prev.start, end: prev.start + rangeStr.length } : null);
        setFormulaSelectingRange({ startRow: formulaSelectingRange.startRow, startCol: formulaSelectingRange.startCol, endRow: row, endCol: col });
        updateCursorPosition(lastRefInsertPos.start + rangeStr.length);
        return;
      }

      const ref = cellAddressToString(row, col);
      // Use ref for immediate cursor position (state might be stale)
      const pos = cursorPosRef.current;

      // Check if we're inside an existing reference - if so, replace it
      const existingRef = findReferenceAtCursor(editingValue, pos);

      let insertPos: number;
      let deleteEnd: number;

      if (existingRef) {
        // Replace existing reference
        insertPos = existingRef.start;
        deleteEnd = existingRef.end;
      } else if (isInsertionPoint(editingValue, pos)) {
        // Insert at cursor (after operator/paren)
        insertPos = pos;
        deleteEnd = pos;
      } else {
        // Default: insert at end
        insertPos = editingValue.length;
        deleteEnd = editingValue.length;
      }

      setLastRefInsertPos({ start: insertPos, end: insertPos + ref.length });
      setEditingValue(prev => prev.substring(0, insertPos) + ref + prev.substring(deleteEnd));
      // Update cursor position to after the inserted reference
      updateCursorPosition(insertPos + ref.length);
      // Start tracking range selection
      setFormulaSelectingRange({ startRow: row, startCol: col, endRow: row, endCol: col });
    }
  }, [isEditingFormula, editingValue, findReferenceAtCursor, isInsertionPoint, updateCursorPosition, lastRefInsertPos, formulaSelectingRange, buildRangeString]);

  // Handle range selection (drag) while editing a formula
  const handleRangeSelect = useCallback((startRow: number, startCol: number, endRow: number, endCol: number) => {
    if (!isEditingFormula) return;

    // Update live preview
    setFormulaSelectingRange({ startRow, startCol, endRow, endCol });

    // Build the range string
    const rangeStr = buildRangeString(startRow, startCol, endRow, endCol);

    // Replace the last inserted reference with the new range
    if (lastRefInsertPos) {
      setEditingValue(prev =>
        prev.substring(0, lastRefInsertPos.start) + rangeStr + prev.substring(lastRefInsertPos.end)
      );
      // Update the end position for the new range string
      setLastRefInsertPos(prev => prev ? { start: prev.start, end: prev.start + rangeStr.length } : null);
      // Update cursor position
      updateCursorPosition(lastRefInsertPos.start + rangeStr.length);
    }
  }, [isEditingFormula, lastRefInsertPos, buildRangeString, updateCursorPosition]);

  // Handle end of range selection
  const handleRangeSelectEnd = useCallback(() => {
    setFormulaSelectingRange(null);
  }, []);

  // Handle canceling range selection (e.g., pressing Escape)
  const handleCancelRangeSelect = useCallback(() => {
    if (lastRefInsertPos && formulaSelectingRange) {
      // Remove the last inserted reference
      setEditingValue(prev =>
        prev.substring(0, lastRefInsertPos.start) + prev.substring(lastRefInsertPos.end)
      );
      updateCursorPosition(lastRefInsertPos.start);
      setLastRefInsertPos(null);
      setFormulaSelectingRange(null);
    }
  }, [lastRefInsertPos, formulaSelectingRange, updateCursorPosition]);

  const handleFormulaBarStartEdit = useCallback(() => {
    const active = selection.getActiveCell();
    if (!editingCell) {
      setEditingCell(active);
      const cell = store.getCell(active.row, active.col);
      const value = cell?.formula || String(cell?.value ?? '');
      setEditingValue(value);
      updateCursorPosition(value.length); // Start cursor at end
      setLastRefInsertPos(null); // Reset insert position tracking
    }
  }, [editingCell, updateCursorPosition]);

  const handleFormulaBarValueChange = useCallback((value: string) => {
    setEditingValue(value);
  }, []);

  // Auto-close unbalanced parentheses in formulas (like Google Sheets)
  const autoCloseParens = useCallback((formula: string): string => {
    if (!formula.startsWith('=')) return formula;

    let openCount = 0;
    for (const char of formula) {
      if (char === '(') openCount++;
      if (char === ')') openCount--;
    }

    if (openCount > 0) {
      return formula + ')'.repeat(openCount);
    }
    return formula;
  }, []);

  const handleFormulaBarCommit = useCallback(() => {
    if (editingCell) {
      const { row, col } = editingCell;
      let trimmed = editingValue.trim();

      const range = { start: { row, col }, end: { row, col } };
      history.startCapture(range);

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
    }
    setEditingCell(null);
  }, [editingCell, editingValue, autoCloseParens]);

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
      <CloudSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => {
          setCloudSidebarOpen(false);
          setTimeout(() => window.dispatchEvent(new Event('resize')), 10);
        }}
        currentWorkbookId={currentWorkbookId}
        currentWorkbookName={currentWorkbookName}
        onOpenFile={handleOpenCloudFile}
        onShowLogin={() => setShowLoginModal(true)}
      />
      <div className="app">
        <Toolbar
          onToggleSidebar={() => {
            setSidebarOpen(!sidebarOpen);
            // Trigger resize for canvas to recalculate
            setTimeout(() => window.dispatchEvent(new Event('resize')), 10);
          }}
          sidebarOpen={sidebarOpen}
          onOpenCharts={() => setShowChartPanel(true)}
          onToggleCloud={() => {
            setCloudSidebarOpen(!cloudSidebarOpen);
            setTimeout(() => window.dispatchEvent(new Event('resize')), 10);
          }}
          cloudOpen={cloudSidebarOpen}
          onShowLogin={() => setShowLoginModal(true)}
        />
        <FormulaBar
          editingValue={editingValue}
          isEditing={editingCell !== null}
          onStartEdit={handleFormulaBarStartEdit}
          onValueChange={handleFormulaBarValueChange}
          onCursorChange={updateCursorPosition}
          onCommit={handleFormulaBarCommit}
          formulaRefs={formulaRefs}
        />
        <div className="grid-wrapper">
          <CanvasGrid
            onCellEdit={handleCellEdit}
            onSelectionChange={handleSelectionChange}
            onCellClick={handleCellClick}
            onRangeSelect={handleRangeSelect}
            onRangeSelectEnd={handleRangeSelectEnd}
            onCancelRangeSelect={handleCancelRangeSelect}
            isEditingFormula={isEditingFormula}
            formulaRefs={formulaRefs}
            formulaSelectingRange={formulaSelectingRange}
          />
          {editingCell && (
            <CellEditor
              row={editingCell.row}
              col={editingCell.col}
              scrollX={scrollPos.x}
              scrollY={scrollPos.y}
              onClose={handleEditorClose}
              onValueChange={setEditingValue}
              onCursorChange={updateCursorPosition}
              onCancelRangeSelect={handleCancelRangeSelect}
              value={editingValue}
              cursorPosition={cursorPosition}
              formulaRefs={formulaRefs}
              isSelectingRange={!!formulaSelectingRange}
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
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}
    </div>
  );
}

export default App;
