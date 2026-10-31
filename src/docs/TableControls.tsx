import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Heading,
  Trash2,
} from "lucide-react";
import type { TableCommand } from "./DocumentEditor";
import "../components/ContextMenu.css";
import "./TableControls.css";

const MAX_ROWS = 8;
const MAX_COLS = 10;

/** Hover a grid to choose the table's size, like Word and Google Docs. */
export function TablePicker({
  onPick,
}: {
  onPick: (rows: number, cols: number) => void;
}) {
  const [size, setSize] = useState({ rows: 1, cols: 1 });
  return (
    <div
      className="toolbar-dropdown table-picker"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div
        className="table-picker-grid"
        style={{ gridTemplateColumns: `repeat(${MAX_COLS}, 18px)` }}
        role="grid"
        aria-label="Table size"
      >
        {Array.from({ length: MAX_ROWS * MAX_COLS }, (_, i) => {
          const r = Math.floor(i / MAX_COLS) + 1;
          const c = (i % MAX_COLS) + 1;
          return (
            <button
              key={i}
              className={`table-picker-cell${r <= size.rows && c <= size.cols ? " on" : ""}`}
              aria-label={`${r} by ${c}`}
              onMouseEnter={() => setSize({ rows: r, cols: c })}
              onFocus={() => setSize({ rows: r, cols: c })}
              onClick={() => onPick(r, c)}
            />
          );
        })}
      </div>
      <div className="table-picker-label">
        {size.cols} × {size.rows}
      </div>
    </div>
  );
}

const ITEMS: (
  | {
      command: TableCommand;
      label: string;
      icon: React.ReactNode;
      danger?: boolean;
    }
  | "divider"
)[] = [
  {
    command: "rowAbove",
    label: "Insert row above",
    icon: <ArrowUpToLine size={16} />,
  },
  {
    command: "rowBelow",
    label: "Insert row below",
    icon: <ArrowDownToLine size={16} />,
  },
  {
    command: "columnLeft",
    label: "Insert column left",
    icon: <ArrowLeftToLine size={16} />,
  },
  {
    command: "columnRight",
    label: "Insert column right",
    icon: <ArrowRightToLine size={16} />,
  },
  "divider",
  {
    command: "headerRow",
    label: "Header row on/off",
    icon: <Heading size={16} />,
  },
  "divider",
  {
    command: "deleteRow",
    label: "Delete row",
    icon: <Trash2 size={16} />,
    danger: true,
  },
  {
    command: "deleteColumn",
    label: "Delete column",
    icon: <Trash2 size={16} />,
    danger: true,
  },
  {
    command: "deleteTable",
    label: "Delete table",
    icon: <Trash2 size={16} />,
    danger: true,
  },
];

/** Right-click in a table: rows, columns, header, delete. */
export function TableContextMenu({
  x,
  y,
  onCommand,
  onClose,
}: {
  x: number;
  y: number;
  onCommand: (command: TableCommand) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.min(x, window.innerWidth - r.width - 8),
      top: Math.min(y, window.innerHeight - r.height - 8),
    });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="context-menu table-context-menu"
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      onMouseDown={(e) => e.preventDefault()}
    >
      {ITEMS.map((item, i) =>
        item === "divider" ? (
          <div key={i} className="context-menu-divider" />
        ) : (
          <button
            key={item.command}
            role="menuitem"
            className={`context-menu-item${item.danger ? " danger" : ""}`}
            onClick={() => {
              onClose();
              onCommand(item.command);
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ),
      )}
    </div>
  );
}
