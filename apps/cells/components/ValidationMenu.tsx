import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { commitCellInput } from "../engine/cellOps";
import { cellDisplayText } from "../engine/dataOps";
import { listItems, validationAt } from "../engine/validationOps";
import "./FilterMenu.css";

const MENU_WIDTH = 200;

interface ValidationMenuProps {
  row: number;
  col: number;
  /** Left edge and bottom of the cell, in grid pixels */
  anchorX: number;
  anchorY: number;
  onClose: () => void;
}

/**
 * The dropdown of a cell with a list rule (Data > Data validation), like
 * Excel's in-cell dropdown: pick an item to put it in the cell.
 */
export function ValidationMenu({
  row,
  col,
  anchorX,
  anchorY,
  onClose,
}: ValidationMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const rule = validationAt(row, col);
  const [items] = useState(() => (rule ? listItems(rule.criteria) : []));
  const current = cellDisplayText(row, col).trim().toLowerCase();
  const [highlight, setHighlight] = useState(() =>
    Math.max(
      0,
      items.findIndex((item) => item.toLowerCase() === current),
    ),
  );

  useEffect(() => {
    menuRef.current?.focus();
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // After the click that opened the menu has finished
    const timer = setTimeout(() =>
      document.addEventListener("mousedown", handleMouseDown),
    );
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [onClose]);

  const pick = (item: string) => {
    commitCellInput(row, col, item);
    onClose();
  };

  const left = Math.max(4, anchorX);
  const top = anchorY + 2;

  return (
    <div
      ref={menuRef}
      className="filter-menu validation-menu"
      style={{
        left,
        top,
        width: MENU_WIDTH,
        maxHeight: `min(280px, calc(100% - ${top + 8}px))`,
      }}
      role="listbox"
      aria-label="Choose an item"
      tabIndex={-1}
      onKeyDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowDown") {
          setHighlight((h) => Math.min(items.length - 1, h + 1));
        }
        if (e.key === "ArrowUp") setHighlight((h) => Math.max(0, h - 1));
        if (e.key === "Enter" && items[highlight] !== undefined) {
          pick(items[highlight]);
        }
      }}
    >
      {items.length === 0 && (
        <div className="filter-menu-empty">The list is empty</div>
      )}
      {items.map((item, i) => (
        <button
          key={item}
          className="filter-menu-item"
          role="option"
          aria-selected={item.toLowerCase() === current}
          style={
            i === highlight ? { background: "var(--bg-hover)" } : undefined
          }
          onMouseEnter={() => setHighlight(i)}
          onClick={() => pick(item)}
        >
          <span style={{ width: 16, display: "inline-flex" }}>
            {item.toLowerCase() === current && <Check size={16} />}
          </span>
          {item}
        </button>
      ))}
    </div>
  );
}
