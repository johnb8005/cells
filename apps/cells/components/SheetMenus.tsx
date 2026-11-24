import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ArrowDownZA,
  Check,
  Funnel,
  FunnelX,
  ListFilter,
  ListChecks,
  ListX,
  Tag,
  Plus,
  Columns3,
  Highlighter,
  Eraser,
  Redo2,
  Rows3,
  TableCellsMerge,
  TableCellsSplit,
  Replace,
  Search,
  Undo2,
  X,
  CopyX,
} from "lucide-react";
import { history } from "../engine/history";
import { findPanel } from "../engine/findOps";
import {
  mergeCells,
  mergeLosesData,
  rangeHasMerge,
  unmergeCells,
} from "../engine/mergeOps";
import { type MergeMode, isSingleCell, normalized } from "../engine/merges";
import { FIND_SHORTCUT, REPLACE_SHORTCUT } from "./FindReplace";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import {
  columnLabel,
  createFilter,
  freeze,
  rangeHasHeader,
  removeFilter,
  sortRange,
  sortSheet,
  sortTargetRange,
  targetRange,
} from "../engine/dataOps";
import { normalizeRange } from "../engine/cellOps";
import {
  clearRulesIn,
  hasRulesIn,
  rulesPanel,
} from "../engine/conditionalFormatOps";
import type { SortKey } from "../engine/sortFilter";
import { hasValidationsIn, removeValidationsIn } from "../engine/validationOps";
import { DataValidationDialog } from "./DataValidationDialog";
import { NamedRangesDialog } from "./NamedRangesDialog";
import { CellRange, cellAddressToString, colToLetter } from "../engine/types";
import {
  type DuplicateResult,
  findDuplicates,
  removeDuplicates,
} from "../engine/removeDuplicates";
import "./SheetMenus.css";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
export const FILTER_SHORTCUT = isMac ? "⌘⇧L" : "Ctrl+Shift+L";
/** Data > Named ranges, like Excel's Name Manager */
export const NAMES_SHORTCUT = isMac ? "⌘F3" : "Ctrl+F3";

/** Data > Create a filter / Remove filter (also Ctrl+Shift+L). */
export function toggleFilter(): void {
  if (store.getFilter()) removeFilter();
  else createFilter();
}

// A toolbar menu button with its dropdown, closing on a click elsewhere
function MenuButton({
  label,
  title,
  className = "",
  children,
}: {
  label: React.ReactNode;
  title?: string;
  className?: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mouseup", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mouseup", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div className="sheet-menu" ref={ref}>
      <button
        className={`sheet-menu-button${open ? " open" : ""} ${className}`}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
        <svg
          className="tb-menu-caret"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M7 10l5 5 5-5z" />
        </svg>
      </button>
      {open && (
        <div className="sheet-menu-dropdown" role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  shortcut,
  checked,
  disabled,
  onClick,
}: {
  icon?: React.ReactNode;
  label: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="sheet-menu-item"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="sheet-menu-icon">
        {checked ? <Check size={16} /> : icon}
      </span>
      <span>{label}</span>
      {shortcut && <span className="sheet-menu-shortcut">{shortcut}</span>}
    </button>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Format > Merge cells, as a toolbar dropdown next to the merge button. */
export function confirmMerge(mode: MergeMode): void {
  const range = selection.getEffectiveRange();
  if (
    mergeLosesData(range, mode) &&
    !window.confirm(
      "Merging cells only keeps the upper-left value. Merge anyway?",
    )
  ) {
    return;
  }
  mergeCells(range, mode);
}

export function MergeMenu() {
  return (
    <MenuButton label="" title="Merge options" className="caret-only">
      {(close) => {
        const range = selection.getEffectiveRange();
        const multi = !isSingleCell(normalized(range));
        const run = (action: () => void) => () => {
          close();
          action();
        };
        return (
          <>
            <MenuItem
              icon={<TableCellsMerge size={16} />}
              label="Merge all"
              disabled={!multi}
              onClick={run(() => confirmMerge("all"))}
            />
            <MenuItem
              icon={<Rows3 size={16} />}
              label="Merge horizontally"
              disabled={!multi}
              onClick={run(() => confirmMerge("horizontal"))}
            />
            <MenuItem
              icon={<Columns3 size={16} />}
              label="Merge vertically"
              disabled={!multi}
              onClick={run(() => confirmMerge("vertical"))}
            />
            <MenuItem
              icon={<TableCellsSplit size={16} />}
              label="Unmerge"
              disabled={!rangeHasMerge(range)}
              onClick={run(() => unmergeCells(range))}
            />
          </>
        );
      }}
    </MenuButton>
  );
}

/** Edit menu: undo, redo, and find and replace. */
export function EditMenu() {
  return (
    <MenuButton label="Edit">
      {(close) => {
        const run = (action: () => void) => () => {
          close();
          action();
        };
        return (
          <>
            <MenuItem
              icon={<Undo2 size={16} />}
              label="Undo"
              shortcut={isMac ? "⌘Z" : "Ctrl+Z"}
              disabled={!history.canUndo()}
              onClick={run(() => history.undo())}
            />
            <MenuItem
              icon={<Redo2 size={16} />}
              label="Redo"
              shortcut={isMac ? "⌘⇧Z" : "Ctrl+Y"}
              disabled={!history.canRedo()}
              onClick={run(() => history.redo())}
            />
            <div className="sheet-menu-divider" />
            <MenuItem
              icon={<Search size={16} />}
              label="Find"
              shortcut={FIND_SHORTCUT}
              onClick={run(() => findPanel.show(false))}
            />
            <MenuItem
              icon={<Replace size={16} />}
              label="Find and replace"
              shortcut={REPLACE_SHORTCUT}
              onClick={run(() => findPanel.show(true))}
            />
          </>
        );
      }}
    </MenuButton>
  );
}

/** View menu: freeze rows and columns, like Google Sheets' View > Freeze. */
export function ViewMenu() {
  return (
    <MenuButton label="View">
      {(close) => {
        const frozen = store.getFrozen();
        const active = selection.getActiveCell();
        const freezeAt = (rows: number, cols: number) => {
          freeze(rows, cols);
          close();
        };
        const rowChoices = [0, 1, 2];
        if (active.row + 1 > 2) rowChoices.push(active.row + 1);
        const colChoices = [0, 1, 2];
        if (active.col + 1 > 2) colChoices.push(active.col + 1);
        return (
          <>
            <div className="sheet-menu-label">Freeze rows</div>
            {rowChoices.map((n) => (
              <MenuItem
                key={`r${n}`}
                label={
                  n === 0
                    ? "No rows"
                    : n > 2
                      ? `Up to row ${n}`
                      : plural(n, "row")
                }
                checked={frozen.rows === n}
                onClick={() => freezeAt(n, frozen.cols)}
              />
            ))}
            <div className="sheet-menu-divider" />
            <div className="sheet-menu-label">Freeze columns</div>
            {colChoices.map((n) => (
              <MenuItem
                key={`c${n}`}
                label={
                  n === 0
                    ? "No columns"
                    : n > 2
                      ? `Up to column ${colToLetter(n - 1)}`
                      : plural(n, "column")
                }
                checked={frozen.cols === n}
                onClick={() => freezeAt(frozen.rows, n)}
              />
            ))}
          </>
        );
      }}
    </MenuButton>
  );
}

/** Format menu: conditional formatting. */
export function FormatMenu() {
  return (
    <MenuButton label="Format">
      {(close) => {
        const range = selection.getEffectiveRange();
        const touched = hasRulesIn(range);
        return (
          <>
            <MenuItem
              icon={<Highlighter size={16} />}
              label="Conditional formatting…"
              onClick={() => {
                rulesPanel.show();
                close();
              }}
            />
            <MenuItem
              icon={<Eraser size={16} />}
              label="Clear conditional formatting from selection"
              disabled={!touched}
              onClick={() => {
                clearRulesIn(range);
                close();
              }}
            />
          </>
        );
      }}
    </MenuButton>
  );
}

/** Data menu: sorting, the filter, data validation and named ranges. */
export function DataMenu() {
  const [sortDialog, setSortDialog] = useState<CellRange | null>(null);
  const [validationDialog, setValidationDialog] = useState(false);
  const [namesDialog, setNamesDialog] = useState(false);
  const [dupesDialog, setDupesDialog] = useState<CellRange | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F3" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setNamesDialog(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <MenuButton label="Data">
        {(close) => {
          const col = selection.getActiveCell().col;
          const letter = colToLetter(col);
          const { minRow, maxRow, minCol, maxCol } = normalizeRange(
            selection.getEffectiveRange(),
          );
          const isRange = minRow !== maxRow || minCol !== maxCol;
          const hasFilter = !!store.getFilter();
          const run = (action: () => void) => {
            action();
            close();
          };
          return (
            <>
              <MenuItem
                icon={<ArrowDownAZ size={16} />}
                label={`Sort sheet by column ${letter} (A → Z)`}
                onClick={() => run(() => sortSheet(col, true))}
              />
              <MenuItem
                icon={<ArrowDownZA size={16} />}
                label={`Sort sheet by column ${letter} (Z → A)`}
                onClick={() => run(() => sortSheet(col, false))}
              />
              <div className="sheet-menu-divider" />
              <MenuItem
                icon={<ArrowDownAZ size={16} />}
                label={`Sort range by column ${letter} (A → Z)`}
                disabled={!isRange}
                onClick={() => run(() => sortTargetRange(true))}
              />
              <MenuItem
                icon={<ArrowDownZA size={16} />}
                label={`Sort range by column ${letter} (Z → A)`}
                disabled={!isRange}
                onClick={() => run(() => sortTargetRange(false))}
              />
              <MenuItem
                icon={<ListFilter size={16} />}
                label="Advanced range sorting options…"
                onClick={() => run(() => setSortDialog(targetRange()))}
              />
              <div className="sheet-menu-divider" />
              <MenuItem
                icon={hasFilter ? <FunnelX size={16} /> : <Funnel size={16} />}
                label={hasFilter ? "Remove filter" : "Create a filter"}
                shortcut={FILTER_SHORTCUT}
                onClick={() => run(toggleFilter)}
              />
              <MenuItem
                icon={<CopyX size={16} />}
                label="Remove duplicates…"
                onClick={() => run(() => setDupesDialog(targetRange()))}
              />
              <div className="sheet-menu-divider" />
              <MenuItem
                icon={<ListChecks size={16} />}
                label="Data validation…"
                onClick={() => run(() => setValidationDialog(true))}
              />
              <MenuItem
                icon={<ListX size={16} />}
                label="Remove data validation"
                disabled={!hasValidationsIn(selection.getEffectiveRange())}
                onClick={() =>
                  run(() => removeValidationsIn(selection.getEffectiveRange()))
                }
              />
              <div className="sheet-menu-divider" />
              <MenuItem
                icon={<Tag size={16} />}
                label="Named ranges…"
                shortcut={NAMES_SHORTCUT}
                onClick={() => run(() => setNamesDialog(true))}
              />
            </>
          );
        }}
      </MenuButton>
      {sortDialog && (
        <SortRangeDialog
          range={sortDialog}
          onClose={() => setSortDialog(null)}
        />
      )}
      {dupesDialog && (
        <RemoveDuplicatesDialog
          range={dupesDialog}
          onClose={() => setDupesDialog(null)}
        />
      )}
      {validationDialog && (
        <DataValidationDialog onClose={() => setValidationDialog(false)} />
      )}
      {namesDialog && (
        <NamedRangesDialog onClose={() => setNamesDialog(false)} />
      )}
    </>
  );
}

/** Google Sheets' "Sort range" dialog: header row and several sort columns. */
export function SortRangeDialog({
  range,
  onClose,
}: {
  range: CellRange;
  onClose: () => void;
}) {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const [hasHeader, setHasHeader] = useState(() => rangeHasHeader(range));
  const activeCol = selection.getActiveCell().col;
  const [keys, setKeys] = useState<SortKey[]>([
    {
      col: Math.min(Math.max(activeCol, minCol), maxCol),
      ascending: true,
    },
  ]);
  const columns: number[] = [];
  for (let c = minCol; c <= maxCol; c++) columns.push(c);
  const unused = columns.filter((c) => !keys.some((k) => k.col === c));

  const update = (i: number, key: Partial<SortKey>) =>
    setKeys((prev) => prev.map((k, j) => (j === i ? { ...k, ...key } : k)));

  const rangeText = `${cellAddressToString(minRow, minCol)}:${cellAddressToString(maxRow, maxCol)}`;

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sort-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="sort-dialog-title">Sort range {rangeText}</h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <label className="sort-dialog-check">
          <input
            type="checkbox"
            checked={hasHeader}
            onChange={(e) => setHasHeader(e.target.checked)}
          />
          Data has header row
        </label>
        {keys.map((key, i) => (
          <div className="sort-dialog-key" key={i}>
            <span className="sort-dialog-by">
              {i === 0 ? "Sort by" : "then by"}
            </span>
            <select
              aria-label={i === 0 ? "Sort by column" : "Then by column"}
              value={key.col}
              onChange={(e) => update(i, { col: Number(e.target.value) })}
            >
              {columns
                .filter((c) => c === key.col || !keys.some((k) => k.col === c))
                .map((c) => (
                  <option key={c} value={c}>
                    {columnLabel(range, c, hasHeader)}
                  </option>
                ))}
            </select>
            <div className="sort-dialog-order" role="radiogroup">
              <label>
                <input
                  type="radio"
                  checked={key.ascending}
                  onChange={() => update(i, { ascending: true })}
                />
                A → Z
              </label>
              <label>
                <input
                  type="radio"
                  checked={!key.ascending}
                  onChange={() => update(i, { ascending: false })}
                />
                Z → A
              </label>
            </div>
            {i > 0 && (
              <button
                className="sort-dialog-remove"
                aria-label="Remove sort column"
                onClick={() =>
                  setKeys((prev) => prev.filter((_, j) => j !== i))
                }
              >
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {unused.length > 0 && (
          <button
            className="sort-dialog-add"
            onClick={() =>
              setKeys((prev) => [...prev, { col: unused[0], ascending: true }])
            }
          >
            <Plus size={16} />
            Add another sort column
          </button>
        )}
        <div className="sort-dialog-actions">
          <button className="sort-dialog-button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="sort-dialog-button primary"
            onClick={() => {
              sortRange(range, keys, hasHeader);
              onClose();
            }}
          >
            Sort
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Data > Remove duplicates, like Excel's: pick the columns to compare and
 * whether the first row is a header, then see how many rows went.
 */
export function RemoveDuplicatesDialog({
  range,
  onClose,
}: {
  range: CellRange;
  onClose: () => void;
}) {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const columns: number[] = [];
  for (let c = minCol; c <= maxCol; c++) columns.push(c);
  const [hasHeader, setHasHeader] = useState(() => rangeHasHeader(range));
  const [chosen, setChosen] = useState<number[]>(columns);
  const [result, setResult] = useState<DuplicateResult | null>(null);
  const preview = findDuplicates(range, chosen, hasHeader);
  const rangeText = `${cellAddressToString(minRow, minCol)}:${cellAddressToString(maxRow, maxCol)}`;
  const toggle = (c: number, on: boolean) =>
    setChosen((prev) =>
      on ? [...prev, c].sort((a, b) => a - b) : prev.filter((x) => x !== c),
    );
  const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog dupes-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dupes-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="dupes-dialog-title">Remove duplicates in {rangeText}</h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        {result ? (
          <p className="dupes-result" role="status">
            {result.removed
              ? `Removed ${rows(result.removed)} with duplicate values. ${rows(result.remaining)} with unique values remain.`
              : "No duplicate values found."}
          </p>
        ) : (
          <>
            <label className="sort-dialog-check">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
              />
              Data has header row
            </label>
            <div className="dupes-columns-head">
              <span>Columns to compare</span>
              <button
                className="dupes-link"
                onClick={() =>
                  setChosen(chosen.length === columns.length ? [] : columns)
                }
              >
                {chosen.length === columns.length
                  ? "Unselect all"
                  : "Select all"}
              </button>
            </div>
            <div className="dupes-columns">
              {columns.map((c) => (
                <label key={c} className="sort-dialog-check">
                  <input
                    type="checkbox"
                    checked={chosen.includes(c)}
                    onChange={(e) => toggle(c, e.target.checked)}
                  />
                  {columnLabel(range, c, hasHeader)}
                </label>
              ))}
            </div>
            <p className="dupes-preview">
              {!chosen.length
                ? "Pick at least one column."
                : preview.removed
                  ? `${rows(preview.removed)} will be removed.`
                  : "No duplicates in these columns."}
            </p>
          </>
        )}
        <div className="sort-dialog-actions">
          {result ? (
            <button className="sort-dialog-button primary" onClick={onClose}>
              OK
            </button>
          ) : (
            <>
              <button className="sort-dialog-button" onClick={onClose}>
                Cancel
              </button>
              <button
                className="sort-dialog-button primary"
                disabled={!chosen.length}
                onClick={() =>
                  setResult(removeDuplicates(range, chosen, hasHeader))
                }
              >
                Remove duplicates
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
