import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownAZ, ArrowDownZA, ChevronDown, Search } from "lucide-react";
import { store } from "../engine/store";
import {
  filterColumnValues,
  setColumnFilter,
  sortFilterColumn,
} from "../engine/dataOps";
import { CONDITION_LABELS, conditionArity } from "../engine/sortFilter";
import type { FilterConditionType } from "../engine/types";
import "./FilterMenu.css";

const MENU_WIDTH = 272;

const CONDITION_GROUPS: FilterConditionType[][] = [
  ["empty", "notEmpty"],
  [
    "textContains",
    "textNotContains",
    "textStartsWith",
    "textEndsWith",
    "textIs",
  ],
  ["gt", "gte", "lt", "lte", "eq", "neq", "between", "notBetween"],
];

interface FilterMenuProps {
  col: number;
  /** Right edge and bottom of the filter button, in grid pixels */
  anchorX: number;
  anchorY: number;
  onClose: () => void;
}

/**
 * The dropdown on a filter header cell, like Google Sheets: sort, filter by
 * condition, and a checklist of the column's values.
 */
export function FilterMenu({
  col,
  anchorX,
  anchorY,
  onClose,
}: FilterMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const criteria = store.getFilter()?.columns[col];
  const values = useMemo(() => filterColumnValues(col), [col]);

  const [hidden, setHidden] = useState(
    () => new Set(criteria?.hiddenValues ?? []),
  );
  const [conditionType, setConditionType] = useState<FilterConditionType | "">(
    criteria?.condition?.type ?? "",
  );
  const [value, setValue] = useState(criteria?.condition?.value ?? "");
  const [value2, setValue2] = useState(criteria?.condition?.value2 ?? "");
  const [showCondition, setShowCondition] = useState(!!criteria?.condition);
  const [showValues, setShowValues] = useState(true);
  const [search, setSearch] = useState("");

  const shown = values.filter((v) =>
    (v.display || "(Blanks)").toLowerCase().includes(search.toLowerCase()),
  );

  // Close on a click outside or Escape
  useEffect(() => {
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

  const left = Math.max(4, anchorX - MENU_WIDTH);
  const top = anchorY + 4;

  const apply = () => {
    const arity = conditionType ? conditionArity(conditionType) : 0;
    setColumnFilter(col, {
      hiddenValues: hidden.size ? [...hidden] : undefined,
      condition: conditionType
        ? {
            type: conditionType,
            value: arity >= 1 ? value : undefined,
            value2: arity === 2 ? value2 : undefined,
          }
        : undefined,
    });
    onClose();
  };

  const toggle = (display: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(display)) next.delete(display);
      else next.add(display);
      return next;
    });
  };

  // "Select all" / "Clear" act on the values the search shows
  const setAll = (visible: boolean) => {
    setHidden((prev) => {
      const next = new Set(prev);
      for (const v of shown) {
        if (visible) next.delete(v.display);
        else next.add(v.display);
      }
      return next;
    });
  };

  const arity = conditionType ? conditionArity(conditionType) : 0;
  const checkedCount = values.filter((v) => !hidden.has(v.display)).length;

  return (
    <div
      ref={menuRef}
      className="filter-menu"
      // Scrolls inside the grid when the lists are long
      style={{
        left,
        top,
        width: MENU_WIDTH,
        maxHeight: `calc(100% - ${top + 8}px)`,
      }}
      role="dialog"
      aria-label="Filter"
      // Keys typed here must not reach the grid's shortcuts
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) apply();
      }}
    >
      <button
        className="filter-menu-item"
        onClick={() => {
          sortFilterColumn(col, true);
          onClose();
        }}
      >
        <ArrowDownAZ size={16} />
        Sort A → Z
      </button>
      <button
        className="filter-menu-item"
        onClick={() => {
          sortFilterColumn(col, false);
          onClose();
        }}
      >
        <ArrowDownZA size={16} />
        Sort Z → A
      </button>

      <div className="filter-menu-divider" />

      <button
        className="filter-menu-section"
        aria-expanded={showCondition}
        onClick={() => setShowCondition(!showCondition)}
      >
        <ChevronDown
          size={14}
          className={showCondition ? "" : "filter-menu-collapsed"}
        />
        Filter by condition
      </button>
      {showCondition && (
        <div className="filter-menu-body">
          <select
            className="filter-menu-select"
            value={conditionType}
            aria-label="Condition"
            onChange={(e) =>
              setConditionType(e.target.value as FilterConditionType | "")
            }
          >
            <option value="">None</option>
            {CONDITION_GROUPS.map((group, i) => (
              <optgroup key={i} label={["Cell", "Text", "Number"][i]}>
                {group.map((type) => (
                  <option key={type} value={type}>
                    {CONDITION_LABELS[type]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {arity >= 1 && (
            <input
              className="filter-menu-input"
              placeholder="Value"
              aria-label="Value"
              value={value}
              autoFocus
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          {arity === 2 && (
            <input
              className="filter-menu-input"
              placeholder="and"
              aria-label="Second value"
              value={value2}
              onChange={(e) => setValue2(e.target.value)}
            />
          )}
        </div>
      )}

      <button
        className="filter-menu-section"
        aria-expanded={showValues}
        onClick={() => setShowValues(!showValues)}
      >
        <ChevronDown
          size={14}
          className={showValues ? "" : "filter-menu-collapsed"}
        />
        Filter by values
      </button>
      {showValues && (
        <div className="filter-menu-body">
          <div className="filter-menu-links">
            <button onClick={() => setAll(true)}>Select all</button>
            <button onClick={() => setAll(false)}>Clear</button>
            <span>
              {checkedCount} of {values.length}
            </span>
          </div>
          <label className="filter-menu-search">
            <Search size={14} />
            <input
              placeholder="Search"
              aria-label="Search values"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="filter-menu-values">
            {shown.map((v) => (
              <label key={v.display} className="filter-menu-value">
                <input
                  type="checkbox"
                  checked={!hidden.has(v.display)}
                  onChange={() => toggle(v.display)}
                />
                <span className={v.display ? "" : "filter-menu-blank"}>
                  {v.display || "(Blanks)"}
                </span>
              </label>
            ))}
            {shown.length === 0 && (
              <div className="filter-menu-empty">No matching values</div>
            )}
          </div>
        </div>
      )}

      <div className="filter-menu-divider" />
      <div className="filter-menu-actions">
        <button className="filter-menu-button" onClick={onClose}>
          Cancel
        </button>
        <button className="filter-menu-button primary" onClick={apply}>
          OK
        </button>
      </div>
    </div>
  );
}
