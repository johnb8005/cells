import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { parseRangeText, rangeToText } from "./ConditionalFormatPanel";
import {
  listItems,
  removeValidationsIn,
  saveValidation,
  validationAt,
} from "../engine/validationOps";
import {
  NUMBER_CONDITIONS,
  numberConditionLabel,
  parseItems,
  parseSource,
} from "../engine/validation";
import { selection } from "../engine/selection";
import type {
  CellRange,
  FilterConditionType,
  ValidationCriteria,
} from "../engine/types";
import "./SheetMenus.css";

type Kind = ValidationCriteria["type"];

const KIND_LABELS: Record<Kind, string> = {
  list: "Dropdown (list of items)",
  listRange: "Dropdown (from a range)",
  number: "Number",
};

/**
 * Data > Data validation, like Excel's dialog and Google Sheets' panel: a
 * range, what it allows, and whether invalid input is refused or flagged.
 * Opens on the rule of the active cell, if it has one.
 */
export function DataValidationDialog({ onClose }: { onClose: () => void }) {
  const active = selection.getActiveCell();
  const existing = validationAt(active.row, active.col);
  const initial = existing?.criteria;

  const [rangeText, setRangeText] = useState(() =>
    rangeToText(existing?.range ?? selection.getEffectiveRange()),
  );
  const [kind, setKind] = useState<Kind>(initial?.type ?? "list");
  const [itemsText, setItemsText] = useState(
    initial?.type === "list" ? initial.items.join(", ") : "",
  );
  const [source, setSource] = useState(
    initial?.type === "listRange" ? initial.source : "",
  );
  const [operator, setOperator] = useState<FilterConditionType>(
    initial?.type === "number" ? initial.condition.type : "between",
  );
  const [value, setValue] = useState(
    initial?.type === "number" ? (initial.condition.value ?? "") : "",
  );
  const [value2, setValue2] = useState(
    initial?.type === "number" ? (initial.condition.value2 ?? "") : "",
  );
  const [reject, setReject] = useState(existing?.reject ?? true);
  const [error, setError] = useState("");
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => firstRef.current?.focus(), []);

  const two = operator === "between" || operator === "notBetween";

  const criteria = (): ValidationCriteria | string => {
    if (kind === "list") {
      const items = parseItems(itemsText);
      return items.length ? { type: "list", items } : "Type at least one item.";
    }
    if (kind === "listRange") {
      return parseSource(source)
        ? { type: "listRange", source: source.trim() }
        : "Enter a range for the list, like F1:F10 or Lists!A1:A20.";
    }
    if (value.trim() === "" || (two && value2.trim() === "")) {
      return "Enter the number(s) to compare with.";
    }
    return {
      type: "number",
      condition: two
        ? { type: operator, value: value.trim(), value2: value2.trim() }
        : { type: operator, value: value.trim() },
    };
  };

  const save = () => {
    const range: CellRange | null = parseRangeText(rangeText);
    if (!range) {
      setError("Enter a range, like A2:A20.");
      return;
    }
    const result = criteria();
    if (typeof result === "string") {
      setError(result);
      return;
    }
    saveValidation(range, result, reject, existing?.id);
    onClose();
  };

  const preview =
    kind === "listRange" && parseSource(source)
      ? listItems({ type: "listRange", source })
      : null;

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog validation-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="validation-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) save();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="validation-dialog-title">Data validation</h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <label className="validation-field">
          Apply to range
          <input
            ref={firstRef}
            value={rangeText}
            onChange={(e) => setRangeText(e.target.value)}
            spellCheck={false}
          />
        </label>

        <label className="validation-field">
          Allow
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>

        {kind === "list" && (
          <label className="validation-field">
            Items, separated by commas
            <input
              value={itemsText}
              onChange={(e) => setItemsText(e.target.value)}
              placeholder="e.g. To do, In progress, Done"
            />
          </label>
        )}

        {kind === "listRange" && (
          <label className="validation-field">
            Range with the items
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="e.g. F2:F10 or Lists!A1:A20"
              spellCheck={false}
            />
            {preview && (
              <span className="validation-hint">
                {preview.length
                  ? `${preview.length} item${preview.length === 1 ? "" : "s"}: ${preview.slice(0, 5).join(", ")}${preview.length > 5 ? ", …" : ""}`
                  : "That range is empty."}
              </span>
            )}
          </label>
        )}

        {kind === "number" && (
          <div className="validation-row">
            <select
              aria-label="Condition"
              value={operator}
              onChange={(e) =>
                setOperator(e.target.value as FilterConditionType)
              }
            >
              {NUMBER_CONDITIONS.map((t) => (
                <option key={t} value={t}>
                  {numberConditionLabel(t)}
                </option>
              ))}
            </select>
            <input
              aria-label={two ? "Minimum" : "Value"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={two ? "Min" : "Value"}
            />
            {two && (
              <>
                <span>and</span>
                <input
                  aria-label="Maximum"
                  value={value2}
                  onChange={(e) => setValue2(e.target.value)}
                  placeholder="Max"
                />
              </>
            )}
          </div>
        )}

        <div className="validation-field" role="radiogroup">
          If the data is invalid
          <label className="sort-dialog-check validation-radio">
            <input
              type="radio"
              checked={reject}
              onChange={() => setReject(true)}
            />
            Reject the input
          </label>
          <label className="sort-dialog-check validation-radio">
            <input
              type="radio"
              checked={!reject}
              onChange={() => setReject(false)}
            />
            Show a warning (keep it, marked in red)
          </label>
        </div>

        {error && (
          <div className="validation-error" role="alert">
            {error}
          </div>
        )}

        <div className="sort-dialog-actions">
          {existing && (
            <button
              className="sort-dialog-button validation-remove"
              onClick={() => {
                const range = parseRangeText(rangeText) ?? existing.range;
                removeValidationsIn(range);
                onClose();
              }}
            >
              Remove rule
            </button>
          )}
          <button className="sort-dialog-button" onClick={onClose}>
            Cancel
          </button>
          <button className="sort-dialog-button primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
