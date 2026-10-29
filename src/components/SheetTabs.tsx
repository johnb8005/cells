import React, { useState, useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { store } from "../engine/store";
import "./SheetTabs.css";

export function SheetTabs() {
  const [, forceUpdate] = useState({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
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
    store.addSheet(`Sheet${n}`);
  };

  const startRename = (id: string) => {
    setDraftName(workbook.sheets.find((s) => s.id === id)?.name ?? "");
    setRenamingId(id);
  };

  const commitRename = () => {
    const name = draftName.trim();
    if (renamingId && name) store.renameSheet(renamingId, name);
    setRenamingId(null);
  };

  const handleDelete = (id: string) => {
    const sheet = workbook.sheets.find((s) => s.id === id);
    if (!sheet) return;
    const hasData = sheet.cells.size > 0;
    if (hasData && !window.confirm(`Delete "${sheet.name}" and its data?`)) {
      return;
    }
    store.deleteSheet(id);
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
                className="sheet-tab-input"
                value={draftName}
                aria-label="Sheet name"
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenamingId(null);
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
    </div>
  );
}
