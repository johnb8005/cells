import React, { useState, useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { store } from "../engine/store";
import { addSheet, deleteSheet, renameSheet } from "../engine/sheetOps";
import "./SheetTabs.css";

interface SheetTabsProps {
  /**
   * True while a formula is being typed: switching tabs keeps the formula
   * open so cells on the other sheet can be clicked into it.
   */
  keepEditorFocus?: boolean;
}

export function SheetTabs({ keepEditorFocus = false }: SheetTabsProps) {
  const [, forceUpdate] = useState({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = store.subscribe(() => forceUpdate({}));
    return unsub;
  }, []);

  useEffect(() => {
    if (renamingId) inputRef.current?.select();
  }, [renamingId]);

  const workbook = store.getWorkbook();
  const activeSheetId = workbook.activeSheetId;
  const canDelete = workbook.sheets.length > 1;

  const handleAddSheet = () => {
    // Pick the first unused "SheetN" so deleting a sheet never causes duplicates
    const names = new Set(workbook.sheets.map((s) => s.name));
    let n = workbook.sheets.length + 1;
    while (names.has(`Sheet${n}`)) n++;
    addSheet(`Sheet${n}`);
  };

  const startRename = (id: string) => {
    setDraftName(workbook.sheets.find((s) => s.id === id)?.name ?? "");
    setRenameError(null);
    setRenamingId(id);
  };

  const cancelRename = () => {
    setRenameError(null);
    setRenamingId(null);
  };

  const commitRename = () => {
    if (!renamingId) return;
    const error = draftName.trim() ? renameSheet(renamingId, draftName) : null;
    if (error) {
      // Keep the field open so the name can be fixed
      setRenameError(error);
      inputRef.current?.focus();
      return;
    }
    cancelRename();
  };

  const handleDelete = (id: string) => {
    const sheet = workbook.sheets.find((s) => s.id === id);
    if (!sheet) return;
    const hasData = sheet.cells.size > 0;
    if (hasData && !window.confirm(`Delete "${sheet.name}" and its data?`)) {
      return;
    }
    deleteSheet(id);
  };

  return (
    <div className="sheet-tabs">
      <button
        className="sheet-tab-add"
        onClick={handleAddSheet}
        title="Add sheet"
        aria-label="Add sheet"
      >
        <Plus size={16} />
      </button>
      <div className="sheet-tabs-list" role="tablist">
        {workbook.sheets.map((sheet) => {
          const isActive = sheet.id === activeSheetId;
          if (renamingId === sheet.id) {
            return (
              <input
                key={sheet.id}
                ref={inputRef}
                className={`sheet-tab-input ${renameError ? "has-error" : ""}`}
                value={draftName}
                aria-label="Sheet name"
                aria-invalid={renameError ? true : undefined}
                aria-describedby={
                  renameError ? "sheet-rename-error" : undefined
                }
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setRenameError(null);
                }}
                onBlur={() => (renameError ? cancelRename() : commitRename())}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") cancelRename();
                }}
                size={Math.max(6, draftName.length + 1)}
              />
            );
          }
          return (
            <div
              key={sheet.id}
              className={`sheet-tab ${isActive ? "active" : ""}`}
            >
              <button
                className="sheet-tab-label"
                role="tab"
                aria-selected={isActive}
                onMouseDown={(e) => {
                  // Don't steal focus from the formula being typed
                  if (keepEditorFocus) e.preventDefault();
                }}
                onClick={() => store.setActiveSheet(sheet.id)}
                onDoubleClick={() => startRename(sheet.id)}
                title="Double-click to rename"
              >
                {sheet.name}
              </button>
              {isActive && canDelete && (
                <button
                  className="sheet-tab-close"
                  onClick={() => handleDelete(sheet.id)}
                  title={`Delete ${sheet.name}`}
                  aria-label={`Delete ${sheet.name}`}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {renameError && (
        <span id="sheet-rename-error" className="sheet-tab-error" role="alert">
          {renameError}
        </span>
      )}
    </div>
  );
}
