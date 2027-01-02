import React, { useState, useCallback, useEffect, useRef } from "react";
import { cellsLive } from "./live";
import { Toolbar } from "./components/Toolbar";
import { FormulaBar } from "./components/FormulaBar";
import { CanvasGrid } from "./components/Grid/Canvas";
import { CellEditor } from "./components/Grid/Editor";
import { SheetTabs } from "./components/SheetTabs";
import { StatusBar, type SaveState } from "./components/StatusBar";
import { Sidebar } from "./components/Sidebar";
import { VaultSidebar } from "@desk/zk/ui/VaultSidebar";
import { ShareLinkDialog } from "@desk/zk/ui/ShareDialog";
import { zkSession } from "@desk/zk/zkSession";
import { FileSpreadsheet } from "lucide-react";
import { SheetDrawings } from "./charts/SheetDrawings";
import { ChartPanel } from "./charts/ChartPanel";
import { WelcomeModal } from "./components/WelcomeModal";
import { store } from "./engine/store";
import { selection } from "./engine/selection";
import { history } from "./engine/history";
import { ValidationNotices } from "./components/ValidationNotices";
import { commitCellInput, editableText } from "./engine/cellOps";
import { formulaEngine } from "./engine/formulas";
import { renameSheet } from "./engine/sheetOps";
import { storage } from "./engine/storage";
import {
  OpenedFileGoneError,
  openedFileFromSearch,
  readOpenedFile,
} from "@desk/platform/openedFiles";
import {
  importSpreadsheetFile,
  sheetNameFromFile,
  UnsupportedSpreadsheetError,
} from "./engine/importFile";
import {
  readDrawersFile,
  savedBackend,
} from "@desk/platform/storage/drawersBlobs";
import type { VaultDoc } from "@desk/zk/zkLibrary";
import {
  CELLS_LIBRARY,
  cellsSync,
  openVaultFile,
  setWorkbookName,
  vaultFileUrl,
  workbookName,
} from "./vault";
import {
  cellAddressToString,
  parseFormulaReferences,
  quoteSheetName,
  FormulaReference,
  colToLetter,
} from "./engine/types";

// CSS imports for Sheets app
import "./components/Toolbar.css";
import "./components/FormulaBar.css";
import "./components/SheetTabs.css";
import "./components/Grid/Canvas.css";
import "./components/Grid/Editor.css";
import "./components/WelcomeModal.css";
import { FindReplace } from "./components/FindReplace";
import { ConditionalFormatPanel } from "./components/ConditionalFormatPanel";
import { findPanel } from "./engine/findOps";
import { IN_SHELL } from "@desk/platform/shellHost";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { fileNameOf } from "@desk/platform/desktopFiles";
import { useDesktopFile } from "@desk/platform/useDesktopFile";
import * as desktopFile from "./desktopFile";

const WELCOME_MODAL_KEY = "eurosheets-welcome-dismissed";

export function App() {
  const [editingCell, setEditingCell] = useState<{
    row: number;
    col: number;
    /** The tab the edited cell is on (the view can move to another tab) */
    sheetId: string;
  } | null>(null);
  // Re-render on tab switches so references can name the other sheet
  const [activeSheetId, setActiveSheetId] = useState(
    store.getWorkbook().activeSheetId,
  );
  useEffect(
    () =>
      store.subscribe(() =>
        setActiveSheetId(store.getWorkbook().activeSheetId),
      ),
    [],
  );
  const [editingValue, setEditingValue] = useState("");
  // 'quick' = started by typing (arrows commit and move, Sheets-style);
  // 'full' = started with Enter/F2/double-click (arrows move the text cursor)
  const [editMode, setEditMode] = useState<"quick" | "full">("full");
  const [scrollPos, setScrollPos] = useState({ x: 0, y: 0 });
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showChartPanel, setShowChartPanel] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(() => {
    // Opening a file from Drawers or the vault skips the welcome modal
    const params = new URLSearchParams(window.location.search);
    if (
      params.has("drawersFile") ||
      params.has("vaultFile") ||
      params.has("file") ||
      params.has("appFile") ||
      window.location.hash.startsWith("#share:")
    ) {
      return false;
    }
    // Check if user has dismissed the welcome modal before
    return !localStorage.getItem(WELCOME_MODAL_KEY);
  });

  const handleWelcomeClose = useCallback(() => {
    setShowWelcomeModal(false);
  }, []);

  const handleWelcomeDontShowAgain = useCallback(() => {
    localStorage.setItem(WELCOME_MODAL_KEY, "true");
  }, []);

  // Open a vault file (this workbook stays saved in this browser)
  const handleOpenVaultFile = useCallback((doc: VaultDoc) => {
    window.location.href = vaultFileUrl(doc);
  }, []);

  // The name the workbook is saved to the vault under
  const [workbookTitle, setWorkbookTitle] = useState(() => workbookName());
  const handleWorkbookRename = useCallback((name: string) => {
    setWorkbookName(name);
    setWorkbookTitle(workbookName());
  }, []);

  // In a Desk shell tab the page title names the tab
  useEffect(() => {
    if (IN_SHELL && !IS_DESKTOP) document.title = `${workbookTitle} · Cells`;
  }, [workbookTitle]);

  // Desktop app: the workbook is a file on disk (see desktopFile.ts)
  const [dirty, setDirty] = useState(false);
  const [, setFileVersion] = useState(0);
  useEffect(() => {
    if (!IS_DESKTOP) return;
    const update = () => setDirty(desktopFile.isDirty());
    const stopStore = store.subscribe(update);
    const stopFile = desktopFile.subscribe(() => {
      update();
      setWorkbookTitle(workbookName());
      setFileVersion((v) => v + 1);
    });
    return () => {
      stopStore();
      stopFile();
    };
  }, []);
  const openFilePath = desktopFile.filePath();
  useDesktopFile({
    appName: "Cells",
    name: openFilePath ? fileNameOf(openFilePath) : workbookTitle,
    dirty,
    onNew: desktopFile.newWorkbook,
    onOpen: () => void desktopFile.openFiles(),
    onSave: desktopFile.save,
    onSaveAs: desktopFile.saveAs,
    onClose: desktopFile.forgetUntitled,
  });

  // Track formula range selection (for drag-to-select)
  const [formulaSelectingRange, setFormulaSelectingRange] = useState<{
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null>(null);

  // Track the last inserted reference position for replacement
  const [lastRefInsertPos, setLastRefInsertPos] = useState<{
    start: number;
    end: number;
  } | null>(null);

  // Track arrow-key reference navigation while editing a formula
  const [refNavRange, setRefNavRange] = useState<{
    anchor: { row: number; col: number };
    head: { row: number; col: number };
  } | null>(null);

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
  const isEditingFormula = editingCell !== null && editingValue.startsWith("=");

  // Parse formula references for highlighting
  const formulaRefs = isEditingFormula
    ? parseFormulaReferences(editingValue)
    : [];
  // The grid only outlines references that point at the sheet on screen
  const viewingEditedSheet = editingCell?.sheetId === activeSheetId;
  const activeSheetName = store.getActiveSheet().name.toLowerCase();
  const visibleRefs = formulaRefs.filter((ref) =>
    ref.sheet
      ? ref.sheet.toLowerCase() === activeSheetName
      : viewingEditedSheet,
  );

  const handleCellEdit = useCallback(
    (row: number, col: number, initialValue?: string) => {
      const cell = store.getCell(row, col);
      // Typing a character replaces the cell content and seeds the editor with it
      const value =
        initialValue !== undefined ? initialValue : editableText(cell);
      setEditMode(initialValue !== undefined ? "quick" : "full");
      setEditingValue(value);
      setEditingCell({ row, col, sheetId: store.getActiveSheet().id });
      updateCursorPosition(value.length); // Start cursor at end
      setLastRefInsertPos(null); // Reset insert position tracking
      setRefNavRange(null);
    },
    [updateCursorPosition],
  );

  const handleEditorClose = useCallback(() => {
    // Return to the edited cell's tab if a reference was picked elsewhere
    if (
      editingCell &&
      store.getWorkbook().activeSheetId !== editingCell.sheetId
    ) {
      store.setActiveSheet(editingCell.sheetId);
    }
    setEditingCell(null);
    setLastRefInsertPos(null);
    setFormulaSelectingRange(null);
    setRefNavRange(null);
  }, [editingCell]);

  const handleSelectionChange = useCallback(() => {
    // Could update formula bar here if needed
  }, []);

  // Build a range string like "A1:B5" or just "A1" if single cell
  const buildRangeString = useCallback(
    (
      startRow: number,
      startCol: number,
      endRow: number,
      endCol: number,
    ): string => {
      const minRow = Math.min(startRow, endRow);
      const maxRow = Math.max(startRow, endRow);
      const minCol = Math.min(startCol, endCol);
      const maxCol = Math.max(startCol, endCol);

      const range =
        minRow === maxRow && minCol === maxCol
          ? cellAddressToString(minRow, minCol)
          : `${cellAddressToString(minRow, minCol)}:${cellAddressToString(maxRow, maxCol)}`;
      // Picked on another tab: name the sheet, like Data!A1:B5
      const active = store.getActiveSheet();
      return editingCell && active.id !== editingCell.sheetId
        ? `${quoteSheetName(active.name)}!${range}`
        : range;
    },
    [editingCell],
  );

  // Check if character at position is an operator or delimiter where cell ref can be inserted
  const isInsertionPoint = useCallback(
    (formula: string, pos: number): boolean => {
      if (pos === 0) return false;
      const charBefore = formula[pos - 1];
      return /[=+\-*\/(<>,^&: ]/.test(charBefore);
    },
    [],
  );

  // Find if cursor is inside an existing cell reference and return its bounds
  const findReferenceAtCursor = useCallback(
    (formula: string, pos: number): { start: number; end: number } | null =>
      parseFormulaReferences(formula).find(
        (ref) => pos >= ref.start && pos <= ref.end,
      ) ?? null,
    [],
  );

  // Handle clicking a cell while editing a formula - insert cell reference.
  // Returns false when the click should just select the cell instead.
  const handleCellClick = useCallback(
    (row: number, col: number, shiftKey?: boolean): boolean => {
      if (isEditingFormula) {
        // Shift+click extends the current range instead of starting a new one
        if (shiftKey && lastRefInsertPos && formulaSelectingRange) {
          // Extend the current range to include the new cell
          const newStartRow = Math.min(formulaSelectingRange.startRow, row);
          const newEndRow = Math.max(formulaSelectingRange.startRow, row);
          const newStartCol = Math.min(formulaSelectingRange.startCol, col);
          const newEndCol = Math.max(formulaSelectingRange.startCol, col);

          const rangeStr = buildRangeString(
            newStartRow,
            newStartCol,
            newEndRow,
            newEndCol,
          );
          setEditingValue(
            (prev) =>
              prev.substring(0, lastRefInsertPos.start) +
              rangeStr +
              prev.substring(lastRefInsertPos.end),
          );
          setLastRefInsertPos((prev) =>
            prev
              ? { start: prev.start, end: prev.start + rangeStr.length }
              : null,
          );
          setFormulaSelectingRange({
            startRow: formulaSelectingRange.startRow,
            startCol: formulaSelectingRange.startCol,
            endRow: row,
            endCol: col,
          });
          updateCursorPosition(lastRefInsertPos.start + rangeStr.length);
          return true;
        }

        const ref = buildRangeString(row, col, row, col);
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
        } else if (editingCell) {
          // The caret is after a value, e.g. "=A1*2|": like Google Sheets,
          // finish the formula and select the clicked cell
          commitCellInput(
            editingCell.row,
            editingCell.col,
            editingValue,
            editingCell.sheetId,
          );
          handleEditorClose();
          return false;
        } else {
          return false;
        }

        setLastRefInsertPos({ start: insertPos, end: insertPos + ref.length });
        setEditingValue(
          (prev) =>
            prev.substring(0, insertPos) + ref + prev.substring(deleteEnd),
        );
        // Update cursor position to after the inserted reference
        updateCursorPosition(insertPos + ref.length);
        // Start tracking range selection
        setFormulaSelectingRange({
          startRow: row,
          startCol: col,
          endRow: row,
          endCol: col,
        });
        // Arrow keys continue reference navigation from the clicked cell
        setRefNavRange({ anchor: { row, col }, head: { row, col } });
        return true;
      }
      return false;
    },
    [
      isEditingFormula,
      editingCell,
      handleEditorClose,
      editingValue,
      findReferenceAtCursor,
      isInsertionPoint,
      updateCursorPosition,
      lastRefInsertPos,
      formulaSelectingRange,
      buildRangeString,
    ],
  );

  // Arrow-key reference selection while editing a formula (Google Sheets style):
  // pressing an arrow when the caret is at an insertion point moves a virtual
  // cursor on the grid and inserts/updates the cell reference in the formula.
  const handleRefNav = useCallback(
    (deltaRow: number, deltaCol: number, extend: boolean): boolean => {
      if (!editingCell) return false;

      const base = refNavRange
        ? refNavRange.head
        : { row: editingCell.row, col: editingCell.col };
      const head = {
        row: Math.max(0, base.row + deltaRow),
        col: Math.max(0, base.col + deltaCol),
      };
      const anchor = extend && refNavRange ? refNavRange.anchor : head;
      const rangeStr = buildRangeString(
        anchor.row,
        anchor.col,
        head.row,
        head.col,
      );

      let insertStart: number;
      let deleteEnd: number;
      if (lastRefInsertPos) {
        insertStart = lastRefInsertPos.start;
        deleteEnd = lastRefInsertPos.end;
      } else {
        const pos = cursorPosRef.current;
        insertStart = pos;
        deleteEnd = pos;
      }

      setEditingValue(
        (prev) =>
          prev.substring(0, insertStart) + rangeStr + prev.substring(deleteEnd),
      );
      setLastRefInsertPos({
        start: insertStart,
        end: insertStart + rangeStr.length,
      });
      updateCursorPosition(insertStart + rangeStr.length);
      setRefNavRange({ anchor, head });
      setFormulaSelectingRange({
        startRow: anchor.row,
        startCol: anchor.col,
        endRow: head.row,
        endCol: head.col,
      });
      return true;
    },
    [
      editingCell,
      refNavRange,
      lastRefInsertPos,
      buildRangeString,
      updateCursorPosition,
    ],
  );

  // Handle range selection (drag) while editing a formula
  const handleRangeSelect = useCallback(
    (startRow: number, startCol: number, endRow: number, endCol: number) => {
      if (!isEditingFormula) return;

      // Update live preview
      setFormulaSelectingRange({ startRow, startCol, endRow, endCol });

      // Build the range string
      const rangeStr = buildRangeString(startRow, startCol, endRow, endCol);

      // Replace the last inserted reference with the new range
      if (lastRefInsertPos) {
        setEditingValue(
          (prev) =>
            prev.substring(0, lastRefInsertPos.start) +
            rangeStr +
            prev.substring(lastRefInsertPos.end),
        );
        // Update the end position for the new range string
        setLastRefInsertPos((prev) =>
          prev
            ? { start: prev.start, end: prev.start + rangeStr.length }
            : null,
        );
        // Update cursor position
        updateCursorPosition(lastRefInsertPos.start + rangeStr.length);
        // Keep arrow-key navigation in sync with the dragged range
        setRefNavRange({
          anchor: { row: startRow, col: startCol },
          head: { row: endRow, col: endCol },
        });
      }
    },
    [
      isEditingFormula,
      lastRefInsertPos,
      buildRangeString,
      updateCursorPosition,
    ],
  );

  // Handle end of range selection
  const handleRangeSelectEnd = useCallback(() => {
    setFormulaSelectingRange(null);
  }, []);

  // Handle canceling range selection (e.g., pressing Escape)
  const handleCancelRangeSelect = useCallback(() => {
    if (lastRefInsertPos && formulaSelectingRange) {
      // Remove the last inserted reference
      setEditingValue(
        (prev) =>
          prev.substring(0, lastRefInsertPos.start) +
          prev.substring(lastRefInsertPos.end),
      );
      updateCursorPosition(lastRefInsertPos.start);
      setLastRefInsertPos(null);
      setFormulaSelectingRange(null);
      setRefNavRange(null);
    }
  }, [lastRefInsertPos, formulaSelectingRange, updateCursorPosition]);

  const handleFormulaBarStartEdit = useCallback(() => {
    const active = selection.getActiveCell();
    if (!editingCell) {
      setEditingCell({ ...active, sheetId: store.getActiveSheet().id });
      setEditMode("full");
      const cell = store.getCell(active.row, active.col);
      const value = editableText(cell);
      setEditingValue(value);
      updateCursorPosition(value.length); // Start cursor at end
      setLastRefInsertPos(null); // Reset insert position tracking
      setRefNavRange(null);
    }
  }, [editingCell, updateCursorPosition]);

  // Called when the user types in the editor or formula bar. Manual typing
  // invalidates the tracked reference-insert position, so reset it.
  const handleUserValueChange = useCallback((value: string) => {
    setEditingValue(value);
    setLastRefInsertPos(null);
    setFormulaSelectingRange(null);
    setRefNavRange(null);
  }, []);

  const handleFormulaBarCommit = useCallback(() => {
    if (editingCell) {
      commitCellInput(
        editingCell.row,
        editingCell.col,
        editingValue,
        editingCell.sheetId,
      );
    }
    handleEditorClose();
  }, [editingCell, editingValue, handleEditorClose]);

  const handleFormulaBarCancel = useCallback(() => {
    handleEditorClose();
  }, [handleEditorClose]);

  const handleScrollChange = useCallback((x: number, y: number) => {
    setScrollPos({ x, y });
  }, []);

  // Initialize storage engine and handle URL params
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let saveTimeout: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      try {
        // Reconnect the vault: a key kept in this tab or device, or back
        // from signing in on zk.nexys.io (then show the vault sidebar)
        const signingIn = zkSession.hasSignInAnswer();
        const restoring =
          signingIn || zkSession.hasStoredKey()
            ? zkSession.restore()
            : Promise.resolve(false);
        if (signingIn) setCloudSidebarOpen(true);

        await storage.initialize();

        // Get workbook ID from URL
        const params = new URLSearchParams(window.location.search);
        const urlWorkbookId = params.get("id");

        const drawersFileId = params.get("drawersFile");
        const vaultFileId = params.get("vaultFile");
        // Signing in rewrites the URL: let it finish before touching it
        if (signingIn) await restoring;

        const diskFile = IS_DESKTOP ? params.get("file") : null;
        // Android app: a spreadsheet another app opened with Desk
        const appFile = openedFileFromSearch(window.location.search);
        if (appFile) {
          // A new workbook of its own; the file there stays as it is
          const workbookId = `wb_${crypto.randomUUID()}`;
          store.createNewWorkbook(workbookId);
          await formulaEngine.initialize();
          formulaEngine.loadWorkbook();
          const file = await readOpenedFile(appFile).catch((e) => {
            alert(
              e instanceof OpenedFileGoneError
                ? e.message
                : `Couldn't open “${appFile.name}”.`,
            );
            return null;
          });
          if (file) await importFileIntoWorkbook(file);
          else await storage.save();
          window.history.replaceState(
            {},
            "",
            `${window.location.pathname}?id=${workbookId}`,
          );
        } else if (IS_DESKTOP && !vaultFileId && !drawersFileId) {
          // Desktop app: open a file from disk (always fresh from the
          // file), or start a new untitled workbook
          const workbookId = diskFile
            ? desktopFile.workbookIdForFile(diskFile)
            : (urlWorkbookId ?? `wb_${crypto.randomUUID()}`);
          if (diskFile || !(await storage.load(workbookId))) {
            store.createNewWorkbook(workbookId);
            await formulaEngine.initialize();
            formulaEngine.loadWorkbook();
          }
          const opened = !!diskFile && (await desktopFile.loadFile(diskFile));
          if (!opened) desktopFile.startUntitled();
          const query = new URLSearchParams({ id: workbookId });
          if (opened) query.set("file", diskFile!);
          window.history.replaceState(
            {},
            "",
            `${window.location.pathname}?${query}`,
          );
        } else if (vaultFileId) {
          // Opened from the vault (sidebar, or "Open with Cells" in
          // Drawers): the vault copy replaces this browser's, unless it
          // can't be read (then keep what's here)
          const opened = await openVaultFile(
            vaultFileId,
            urlWorkbookId ?? undefined,
          ).catch((e) => {
            if (!(e instanceof UnsupportedSpreadsheetError)) throw e;
            alert(e.message);
            return null;
          });
          const workbookId =
            opened && opened !== "locked"
              ? opened
              : (urlWorkbookId ?? `wb_${crypto.randomUUID()}`);
          if (
            (!opened || opened === "locked") &&
            !(await storage.load(workbookId))
          ) {
            store.createNewWorkbook(workbookId);
            await formulaEngine.initialize();
            formulaEngine.loadWorkbook();
          }
          // Locked: keep the file in the URL and open it after signing in
          if (opened === "locked") {
            setCloudSidebarOpen(true);
            const stop = zkSession.subscribe(() => {
              if (zkSession.getState().status !== "unlocked") return;
              stop();
              window.location.reload();
            });
          }
          if (opened !== "locked")
            window.history.replaceState(
              {},
              "",
              `${window.location.pathname}?id=${workbookId}`,
            );
        } else if (urlWorkbookId) {
          // Try to load specific workbook by ID
          const loaded = await storage.load(urlWorkbookId);
          if (!loaded) {
            // Workbook not found, create new one with this ID
            store.createNewWorkbook(urlWorkbookId);
            await formulaEngine.initialize();
            formulaEngine.loadWorkbook();
            // Opened from Drawers: import the file into the new workbook
            if (drawersFileId) await importDrawersFile(drawersFileId);
          }
          if (drawersFileId) {
            window.history.replaceState(
              {},
              "",
              `${window.location.pathname}?id=${urlWorkbookId}`,
            );
          }
        } else {
          // No URL ID - try to load any existing workbook
          const loaded = await storage.load();
          const currentWorkbook = store.getWorkbook();
          // Update URL with workbook ID
          if (currentWorkbook?.id) {
            const newUrl = `${window.location.pathname}?id=${currentWorkbook.id}`;
            window.history.replaceState({}, "", newUrl);
          }
        }

        // Desktop app, opened from the vault or Drawers: no file on disk
        if (IS_DESKTOP && (vaultFileId || drawersFileId))
          desktopFile.startUntitled(true);
        setWorkbookTitle(workbookName());
        cellsSync.refresh();
        // Edit live with everyone who has this vault document open
        cellsLive.start();
        // Changes waiting since last time (closed while offline or locked)
        void restoring.then(() => cellsSync.resume());

        // Save on every change (debounced to avoid too many writes); the
        // vault copy follows when this workbook is kept there
        unsubscribe = store.subscribe(() => {
          cellsSync.changed();
          if (saveTimeout) clearTimeout(saveTimeout);
          setSaveState("saving");
          saveTimeout = setTimeout(async () => {
            const ok = await storage.save();
            setSaveState(ok ? "saved" : "error");
          }, 500);
        });
      } catch (err) {
        console.error("Failed to initialize storage:", err);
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
      // Find (Ctrl+F) and Find and replace (Ctrl+H, ⌘⇧H on a Mac), even
      // from the find panel's own fields
      const mac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const mod = mac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && (key === "f" || key === "h")) {
        const replace = key === "h";
        if (!replace || !mac || e.shiftKey) {
          e.preventDefault();
          findPanel.show(replace);
          return;
        }
      }
      // Let inputs (cell editor, formula bar) handle their own keys
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const ctrlKey = isMac ? e.metaKey : e.ctrlKey;

      if (ctrlKey && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        history.undo();
      } else if (ctrlKey && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        history.redo();
      } else if (ctrlKey && e.key === "b") {
        e.preventDefault();
        const cell = store.getCell(
          selection.getActiveCell().row,
          selection.getActiveCell().col,
        );
        store.setRangeFormat(selection.getEffectiveRange(), {
          bold: !cell?.format?.bold,
        });
      } else if (ctrlKey && e.key === "i") {
        e.preventDefault();
        const cell = store.getCell(
          selection.getActiveCell().row,
          selection.getActiveCell().col,
        );
        store.setRangeFormat(selection.getEffectiveRange(), {
          italic: !cell?.format?.italic,
        });
      } else if (ctrlKey && e.key === "u") {
        e.preventDefault();
        const cell = store.getCell(
          selection.getActiveCell().row,
          selection.getActiveCell().col,
        );
        store.setRangeFormat(selection.getEffectiveRange(), {
          underline: !cell?.format?.underline,
        });
      }
      // Copy/cut/paste are handled by the grid (see CanvasGrid) with full
      // formula/format support and undo history.
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <div style={{ display: "flex", height: "100%", width: "100%" }}>
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => {
          setSidebarOpen(false);
          setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
        }}
      />
      <VaultSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => {
          setCloudSidebarOpen(false);
          setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
        }}
        appName="Cells"
        noun="spreadsheet"
        library={CELLS_LIBRARY}
        sync={cellsSync}
        name={workbookTitle}
        onNameChange={handleWorkbookRename}
        onOpen={handleOpenVaultFile}
        icon={<FileSpreadsheet size={20} />}
      />
      <ShareLinkDialog
        appName="Cells"
        noun="spreadsheet"
        onOpen={(id) => {
          window.location.href = `${location.pathname}?vaultFile=${encodeURIComponent(id)}`;
        }}
      />
      <div className="app">
        <Toolbar
          onToggleSidebar={() => {
            setSidebarOpen(!sidebarOpen);
            // Trigger resize for canvas to recalculate
            setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
          }}
          sidebarOpen={sidebarOpen}
          onOpenCharts={() => setShowChartPanel(true)}
          onToggleCloud={() => {
            setCloudSidebarOpen(!cloudSidebarOpen);
            setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
          }}
          cloudOpen={cloudSidebarOpen}
        />
        <FormulaBar
          editingValue={editingValue}
          isEditing={editingCell !== null}
          onStartEdit={handleFormulaBarStartEdit}
          onValueChange={handleUserValueChange}
          onCursorChange={updateCursorPosition}
          onCommit={handleFormulaBarCommit}
          onCancel={handleFormulaBarCancel}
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
            onScrollChange={handleScrollChange}
            isEditingFormula={isEditingFormula}
            formulaRefs={visibleRefs}
            formulaSelectingRange={formulaSelectingRange}
          />
          <SheetDrawings scrollX={scrollPos.x} scrollY={scrollPos.y} />
          <FindReplace />
          <ConditionalFormatPanel />
          {editingCell && (
            <CellEditor
              row={editingCell.row}
              col={editingCell.col}
              sheetId={editingCell.sheetId}
              scrollX={scrollPos.x}
              scrollY={scrollPos.y}
              onClose={handleEditorClose}
              onValueChange={handleUserValueChange}
              onCursorChange={updateCursorPosition}
              onCancelRangeSelect={handleCancelRangeSelect}
              onRefNav={handleRefNav}
              isRefNavActive={refNavRange !== null}
              quickEdit={editMode === "quick"}
              value={editingValue}
              cursorPosition={cursorPosition}
              formulaRefs={formulaRefs}
              isSelectingRange={!!formulaSelectingRange}
            />
          )}
        </div>
        <SheetTabs keepEditorFocus={isEditingFormula} />
        <StatusBar
          saveState={saveState}
          file={
            IS_DESKTOP && !desktopFile.keepsWorkingCopy()
              ? { path: openFilePath, dirty }
              : undefined
          }
        />
      </div>
      <ValidationNotices />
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

/** Import a spreadsheet stored in Drawers into the (new, empty) current workbook. */
async function importDrawersFile(fileId: string): Promise<void> {
  const file =
    savedBackend() === "zk"
      ? await (await import("@desk/zk/zkFiles")).readVaultFile(fileId)
      : await readDrawersFile(fileId);
  if (!file) {
    console.error("Drawers file not found:", fileId);
    return;
  }
  await importFileIntoWorkbook(file);
}

/** Imports a spreadsheet file into the (new) workbook open now, and saves it. */
async function importFileIntoWorkbook(file: File): Promise<void> {
  try {
    await importSpreadsheetFile(file);
    const sheet = store.getActiveSheet();
    renameSheet(sheet.id, sheetNameFromFile(file.name));
    await storage.save();
  } catch (err) {
    if (err instanceof UnsupportedSpreadsheetError) alert(err.message);
    else {
      console.error("Failed to open the file in Cells:", err);
      alert(`Couldn't read “${file.name}”.`);
    }
  }
}
