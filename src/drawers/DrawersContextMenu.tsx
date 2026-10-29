import React, { useLayoutEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { downloadFiles, openInCells, useDrawersUi } from "./drawersActions";
import { canOpenInCells } from "./drawersUtils";

interface DrawersContextMenuProps {
  x: number;
  y: number;
  fileId: string | null;
  onClose: () => void;
}

export function DrawersContextMenu({
  x,
  y,
  fileId,
  onClose,
}: DrawersContextMenuProps) {
  const ui = useDrawersUi();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Keep the menu on screen near the right / bottom edges
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
    el.querySelector<HTMLButtonElement>("button")?.focus();
  }, [x, y]);

  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  const file = fileId ? drawersStore.getFile(fileId) : null;
  const selection = drawersStore.getSelectedItems();
  const targets =
    file && selection.some((f) => f.id === file.id)
      ? selection
      : file
        ? [file]
        : [];
  const multiple = targets.length > 1;

  return (
    <div
      ref={ref}
      className="dr-context-menu"
      role="menu"
      style={pos}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!file ? (
        <>
          <button
            role="menuitem"
            onClick={run(() => drawersStore.createFolder())}
          >
            <FolderPlus size={16} aria-hidden />
            New folder
          </button>
          <button role="menuitem" onClick={run(ui.pickUpload)}>
            <Upload size={16} aria-hidden />
            Upload files
          </button>
        </>
      ) : (
        <>
          {!multiple && (
            <button role="menuitem" onClick={run(() => ui.openFile(file))}>
              {file.type === "folder" ? (
                <FolderOpen size={16} aria-hidden />
              ) : (
                <Eye size={16} aria-hidden />
              )}
              {file.type === "folder" ? "Open" : "Preview"}
              <kbd>Enter</kbd>
            </button>
          )}
          {!multiple && canOpenInCells(file) && (
            <button role="menuitem" onClick={run(() => openInCells(file))}>
              <FileSpreadsheet size={16} aria-hidden />
              Open in Cells
            </button>
          )}
          {targets.some((f) => f.type === "file") && (
            <button role="menuitem" onClick={run(() => downloadFiles(targets))}>
              <Download size={16} aria-hidden />
              Download{multiple ? ` ${targets.length} items` : ""}
            </button>
          )}
          <div className="dr-dropdown-divider" />
          {!multiple && (
            <button
              role="menuitem"
              onClick={run(() => drawersStore.startRename(file.id))}
            >
              <Pencil size={16} aria-hidden />
              Rename
              <kbd>F2</kbd>
            </button>
          )}
          {!multiple && (
            <button
              role="menuitem"
              onClick={run(() => void drawersStore.duplicateFile(file.id))}
            >
              <Copy size={16} aria-hidden />
              Make a copy
            </button>
          )}
          <button
            role="menuitem"
            onClick={run(() => ui.requestMove(targets.map((f) => f.id)))}
          >
            <FolderInput size={16} aria-hidden />
            Move to…
          </button>
          <div className="dr-dropdown-divider" />
          <button
            role="menuitem"
            className="danger"
            onClick={run(() => ui.requestDelete(targets.map((f) => f.id)))}
          >
            <Trash2 size={16} aria-hidden />
            Delete{multiple ? ` ${targets.length} items` : ""}
            <kbd>Del</kbd>
          </button>
        </>
      )}
    </div>
  );
}
