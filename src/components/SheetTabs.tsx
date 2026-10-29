import React, { useState, useEffect } from "react";
import { store } from "../engine/store";
import "./SheetTabs.css";

export function SheetTabs() {
  const [, forceUpdate] = useState({});

  useEffect(() => {
    const unsub = store.subscribe(() => forceUpdate({}));
    return unsub;
  }, []);

  const workbook = store.getWorkbook();
  const activeSheetId = workbook.activeSheetId;

  const handleAddSheet = () => {
    store.addSheet();
  };

  const handleSelectSheet = (id: string) => {
    store.setActiveSheet(id);
  };

  const handleDoubleClick = (id: string) => {
    const newName = prompt(
      "Enter sheet name:",
      workbook.sheets.find((s) => s.id === id)?.name,
    );
    if (newName) {
      store.renameSheet(id, newName);
    }
  };

  return (
    <div className="sheet-tabs">
      <button
        className="sheet-tab-add"
        onClick={handleAddSheet}
        title="Add Sheet"
      >
        +
      </button>
      <div className="sheet-tabs-list">
        {workbook.sheets.map((sheet) => (
          <button
            key={sheet.id}
            className={`sheet-tab ${sheet.id === activeSheetId ? "active" : ""}`}
            onClick={() => handleSelectSheet(sheet.id)}
            onDoubleClick={() => handleDoubleClick(sheet.id)}
          >
            {sheet.name}
          </button>
        ))}
      </div>
    </div>
  );
}
