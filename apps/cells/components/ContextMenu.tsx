import React, { useEffect, useRef } from "react";
import {
  Plus,
  Minus,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Copy,
  Clipboard,
  Scissors,
  ArrowDownAZ,
  ArrowDownZA,
  Funnel,
  FunnelX,
  ClipboardType,
  Paintbrush,
  ArrowDownUp,
  Eye,
  EyeOff,
  StickyNote,
  Link2,
  Unlink,
} from "lucide-react";
import { LINK_SHORTCUT } from "./CellLink";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
import "@desk/shell/ContextMenu.css";

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export interface ContextMenuProps {
  position: ContextMenuPosition;
  row: number;
  col: number;
  /**
   * Rows / columns the insert and delete items act on (the selection);
   * 0 hides those items (whole columns selected have no row items)
   */
  rowCount?: number;
  colCount?: number;
  onClose: () => void;
  onInsertRowAbove: () => void;
  onInsertRowBelow: () => void;
  onDeleteRow: () => void;
  onInsertColumnLeft: () => void;
  onInsertColumnRight: () => void;
  onDeleteColumn: () => void;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  /** Paste special: values only, format only, transposed */
  onPasteSpecial?: (special: "values" | "formats" | "transpose") => void;
  onHideRows?: () => void;
  onUnhideRows?: () => void;
  onHideColumns?: () => void;
  onUnhideColumns?: () => void;
  onClearContents?: () => void;
  /** Insert note / Edit note on the clicked cell (Shift+F2) */
  onEditNote?: () => void;
  noteLabel?: string;
  /** Insert link / Edit link (Ctrl+K) */
  onEditLink?: () => void;
  linkLabel?: string;
  onRemoveLinks?: () => void;
  /** Delete the notes in the selection */
  onDeleteNotes?: () => void;
  /** "Sort range" or "Sort sheet by column B" */
  sortLabel?: string;
  onSortAscending?: () => void;
  onSortDescending?: () => void;
  hasFilter?: boolean;
  onToggleFilter?: () => void;
}

export function ContextMenu({
  position,
  row,
  col,
  rowCount = 1,
  colCount = 1,
  onClose,
  onInsertRowAbove,
  onInsertRowBelow,
  onDeleteRow,
  onInsertColumnLeft,
  onInsertColumnRight,
  onDeleteColumn,
  onCut,
  onCopy,
  onPaste,
  onPasteSpecial,
  onHideRows,
  onUnhideRows,
  onHideColumns,
  onUnhideColumns,
  onClearContents,
  onEditNote,
  noteLabel,
  onEditLink,
  linkLabel,
  onRemoveLinks,
  onDeleteNotes,
  sortLabel,
  onSortAscending,
  onSortDescending,
  hasFilter,
  onToggleFilter,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  // Adjust position to keep menu in viewport
  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      if (rect.right > viewportWidth) {
        menuRef.current.style.left = `${position.x - rect.width}px`;
      }
      if (rect.bottom > viewportHeight) {
        // Flip above the pointer, but never past the top of the window
        menuRef.current.style.top = `${Math.max(8, Math.min(position.y - rect.height, viewportHeight - rect.height - 8))}px`;
      }
    }
  }, [position]);

  const rows = rowCount > 1 ? `${rowCount} rows` : "row";
  const cols = colCount > 1 ? `${colCount} columns` : "column";

  const handleAction = (action: () => void) => {
    action();
    onClose();
  };

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: position.x, top: position.y }}
    >
      {/* Clipboard actions */}
      {onCut && (
        <button
          className="context-menu-item"
          onClick={() => handleAction(onCut)}
        >
          <Scissors size={16} />
          <span>Cut</span>
          <span className="shortcut">Ctrl+X</span>
        </button>
      )}
      {onCopy && (
        <button
          className="context-menu-item"
          onClick={() => handleAction(onCopy)}
        >
          <Copy size={16} />
          <span>Copy</span>
          <span className="shortcut">Ctrl+C</span>
        </button>
      )}
      {onPaste && (
        <button
          className="context-menu-item"
          onClick={() => handleAction(onPaste)}
        >
          <Clipboard size={16} />
          <span>Paste</span>
          <span className="shortcut">Ctrl+V</span>
        </button>
      )}

      {onPasteSpecial && (
        <>
          <div className="context-menu-label">Paste special</div>
          <button
            className="context-menu-item sub"
            onClick={() => handleAction(() => onPasteSpecial("values"))}
          >
            <ClipboardType size={16} />
            <span>Values only</span>
            <span className="shortcut">{isMac ? "⌘⇧V" : "Ctrl+Shift+V"}</span>
          </button>
          <button
            className="context-menu-item sub"
            onClick={() => handleAction(() => onPasteSpecial("formats"))}
          >
            <Paintbrush size={16} />
            <span>Format only</span>
          </button>
          <button
            className="context-menu-item sub"
            onClick={() => handleAction(() => onPasteSpecial("transpose"))}
          >
            <ArrowDownUp size={16} />
            <span>Transposed</span>
          </button>
        </>
      )}

      {(onCut || onCopy || onPaste) && <div className="context-menu-divider" />}

      {rowCount > 0 && (
        <>
          {/* Row actions */}
          <button
            className="context-menu-item"
            onClick={() => handleAction(onInsertRowAbove)}
          >
            <ArrowUp size={16} />
            <span>Insert {rows} above</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => handleAction(onInsertRowBelow)}
          >
            <ArrowDown size={16} />
            <span>Insert {rows} below</span>
          </button>
          <button
            className="context-menu-item danger"
            onClick={() => handleAction(onDeleteRow)}
          >
            <Minus size={16} />
            <span>Delete {rows}</span>
          </button>
          {onHideRows && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onHideRows)}
            >
              <EyeOff size={16} />
              <span>Hide {rows}</span>
            </button>
          )}
          {onUnhideRows && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onUnhideRows)}
            >
              <Eye size={16} />
              <span>Unhide rows</span>
            </button>
          )}
        </>
      )}

      {rowCount > 0 && colCount > 0 && <div className="context-menu-divider" />}

      {colCount > 0 && (
        <>
          {/* Column actions */}
          <button
            className="context-menu-item"
            onClick={() => handleAction(onInsertColumnLeft)}
          >
            <ArrowLeft size={16} />
            <span>Insert {cols} left</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => handleAction(onInsertColumnRight)}
          >
            <ArrowRight size={16} />
            <span>Insert {cols} right</span>
          </button>
          <button
            className="context-menu-item danger"
            onClick={() => handleAction(onDeleteColumn)}
          >
            <Minus size={16} />
            <span>Delete {cols}</span>
          </button>
          {onHideColumns && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onHideColumns)}
            >
              <EyeOff size={16} />
              <span>Hide {cols}</span>
            </button>
          )}
          {onUnhideColumns && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onUnhideColumns)}
            >
              <Eye size={16} />
              <span>Unhide columns</span>
            </button>
          )}
        </>
      )}

      {onSortAscending && onSortDescending && (
        <>
          <div className="context-menu-divider" />
          <button
            className="context-menu-item"
            onClick={() => handleAction(onSortAscending)}
          >
            <ArrowDownAZ size={16} />
            <span>{sortLabel ?? "Sort"} (A → Z)</span>
          </button>
          <button
            className="context-menu-item"
            onClick={() => handleAction(onSortDescending)}
          >
            <ArrowDownZA size={16} />
            <span>{sortLabel ?? "Sort"} (Z → A)</span>
          </button>
        </>
      )}
      {onToggleFilter && (
        <button
          className="context-menu-item"
          onClick={() => handleAction(onToggleFilter)}
        >
          {hasFilter ? <FunnelX size={16} /> : <Funnel size={16} />}
          <span>{hasFilter ? "Remove filter" : "Create a filter"}</span>
        </button>
      )}

      {onEditLink && (
        <>
          <div className="context-menu-divider" />
          <button
            className="context-menu-item"
            onClick={() => handleAction(onEditLink)}
          >
            <Link2 size={16} />
            <span>{linkLabel ?? "Insert link"}</span>
            <span className="shortcut">{LINK_SHORTCUT}</span>
          </button>
          {onRemoveLinks && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onRemoveLinks)}
            >
              <Unlink size={16} />
              <span>Remove link</span>
            </button>
          )}
        </>
      )}

      {onEditNote && (
        <>
          <div className="context-menu-divider" />
          <button
            className="context-menu-item"
            onClick={() => handleAction(onEditNote)}
          >
            <StickyNote size={16} />
            <span>{noteLabel ?? "Insert note"}</span>
            <span className="shortcut">Shift+F2</span>
          </button>
          {onDeleteNotes && (
            <button
              className="context-menu-item"
              onClick={() => handleAction(onDeleteNotes)}
            >
              <Trash2 size={16} />
              <span>Delete note</span>
            </button>
          )}
        </>
      )}

      {onClearContents && (
        <>
          <div className="context-menu-divider" />
          <button
            className="context-menu-item"
            onClick={() => handleAction(onClearContents)}
          >
            <Trash2 size={16} />
            <span>Clear contents</span>
            <span className="shortcut">Del</span>
          </button>
        </>
      )}
    </div>
  );
}
