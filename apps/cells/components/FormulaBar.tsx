import React, { useState, useEffect, useRef, useCallback } from "react";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { cellAddressToString, FormulaReference } from "../engine/types";
import {
  getFunctionSuggestions,
  extractFunctionAtCursor,
  findCurrentFunction,
  FunctionDef,
  getAllFunctions,
} from "../engine/functions";
import { formulaEngine } from "../engine/formulas";
import { editableText } from "../engine/cellOps";
import { FormulaAutocomplete, ParameterHint } from "./FormulaAutocomplete";
import { Check, X, ChevronDown, ChevronUp, FunctionSquare } from "lucide-react";
import "./FormulaBar.css";

interface FormulaBarProps {
  editingValue: string;
  isEditing: boolean;
  onStartEdit: () => void;
  onValueChange: (value: string) => void;
  onCursorChange?: (position: number) => void;
  onCommit: () => void;
  onCancel?: () => void;
  formulaRefs?: FormulaReference[];
}

export function FormulaBar({
  editingValue,
  isEditing,
  onStartEdit,
  onValueChange,
  onCursorChange,
  onCommit,
  onCancel,
  formulaRefs = [],
}: FormulaBarProps) {
  const [, forceUpdate] = useState({});
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<FunctionDef[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [autocompletePos, setAutocompletePos] = useState<{
    start: number;
    name: string;
  } | null>(null);
  const [cursorPos, setCursorPos] = useState(0);
  // Hints follow the caret: only show them here while typing in the bar
  const [hasFocus, setHasFocus] = useState(false);

  // Parameter hint state
  const [paramHint, setParamHint] = useState<{
    fn: FunctionDef;
    paramIndex: number;
  } | null>(null);

  // Validation state
  const [validationError, setValidationError] = useState<string | null>(null);

  // Expand state for long formulas
  const [isExpanded, setIsExpanded] = useState(false);

  // Function dropdown state
  const [showFnDropdown, setShowFnDropdown] = useState(false);
  const fnDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsub = selection.subscribe(() => forceUpdate({}));
    return unsub;
  }, []);

  // Close function dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        fnDropdownRef.current &&
        !fnDropdownRef.current.contains(e.target as Node)
      ) {
        setShowFnDropdown(false);
      }
    };
    if (showFnDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showFnDropdown]);

  // Handle cancel
  const handleCancel = useCallback(() => {
    setSuggestions([]);
    setParamHint(null);
    setIsExpanded(false);
    if (onCancel) {
      onCancel();
    } else {
      onCommit();
    }
  }, [onCancel, onCommit]);

  // Insert function from dropdown
  const handleInsertFunction = useCallback(
    (fn: FunctionDef) => {
      onStartEdit();
      const newValue = `=${fn.name}(`;
      onValueChange(newValue);
      setShowFnDropdown(false);

      // Focus input and position cursor
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const pos = newValue.length;
          inputRef.current.setSelectionRange(pos, pos);
          setCursorPos(pos);
          onCursorChange?.(pos);
        }
      });
    },
    [onStartEdit, onValueChange, onCursorChange],
  );

  // Flag real syntax errors once typing pauses. A formula that is only
  // unfinished ("=", "=A1+") is not an error yet, as in Google Sheets.
  useEffect(() => {
    if (!isEditing || !editingValue.startsWith("=")) {
      setValidationError(null);
      return;
    }

    const validation = formulaEngine.validateFormula(editingValue);
    if (validation.valid || validation.errorType === "INCOMPLETE") {
      setValidationError(null);
      return;
    }
    const timer = setTimeout(
      () => setValidationError(validation.error || "Invalid formula"),
      600,
    );
    return () => clearTimeout(timer);
  }, [editingValue, isEditing]);

  // Update autocomplete when editing value or cursor changes
  useEffect(() => {
    if (!isEditing || !hasFocus || !editingValue.startsWith("=")) {
      setSuggestions([]);
      setParamHint(null);
      return;
    }

    // Check for function being typed
    const fnAtCursor = extractFunctionAtCursor(editingValue, cursorPos);
    if (fnAtCursor && fnAtCursor.name.length > 0) {
      const matches = getFunctionSuggestions(fnAtCursor.name);
      setSuggestions(matches);
      setSelectedIndex(0);
      setAutocompletePos(fnAtCursor);
      setParamHint(null);
    } else {
      setSuggestions([]);
      setAutocompletePos(null);

      // Check for parameter hints
      const currentFn = findCurrentFunction(editingValue, cursorPos);
      setParamHint(currentFn);
    }
  }, [editingValue, cursorPos, isEditing, hasFocus]);

  const activeCell = selection.getActiveCell();
  const cell = store.getCell(activeCell.row, activeCell.col);
  const displayValue = isEditing ? editingValue : editableText(cell);

  const cellAddress = cellAddressToString(activeCell.row, activeCell.col);
  const isFormula = displayValue.startsWith("=");

  // Report cursor position changes
  const handleSelectionChange = useCallback(() => {
    if (inputRef.current) {
      const pos = inputRef.current.selectionStart ?? 0;
      setCursorPos(pos);
      onCursorChange?.(pos);
    }
  }, [onCursorChange]);

  // Handle autocomplete selection
  const handleSelectFunction = useCallback(
    (fn: FunctionDef) => {
      if (!autocompletePos) return;

      // Replace the partial function name with the full name + opening paren
      const before = editingValue.substring(0, autocompletePos.start);
      const after = editingValue.substring(
        autocompletePos.start + autocompletePos.name.length,
      );
      const newValue = before + fn.name + "(" + after;
      const newPos = autocompletePos.start + fn.name.length + 1;

      // Update local state first
      setCursorPos(newPos);
      setSuggestions([]);

      // Then update parent
      onValueChange(newValue);
      onCursorChange?.(newPos);

      // Ensure focus returns to input after React re-renders
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(newPos, newPos);
        }
      });
    },
    [autocompletePos, editingValue, onValueChange, onCursorChange],
  );

  // Handle blur - don't commit if clicking on interactive elements
  const handleBlur = useCallback(
    (e: React.FocusEvent) => {
      setHasFocus(false);
      const relatedTarget = e.relatedTarget as HTMLElement;

      // Don't commit if clicking on interactive elements
      if (
        relatedTarget?.closest(".canvas-grid-container") ||
        relatedTarget?.closest(".formula-autocomplete") ||
        relatedTarget?.closest(".parameter-hint") ||
        relatedTarget?.closest(".cell-editor-container") ||
        relatedTarget?.closest(".formula-bar")
      ) {
        return;
      }

      // When editing a formula, use a delay to allow cell click events to fire
      if (editingValue.startsWith("=")) {
        setTimeout(() => {
          if (document.activeElement !== inputRef.current) {
            const active = document.activeElement as HTMLElement;
            if (
              !active?.closest(".canvas-grid-container") &&
              !active?.closest(".formula-autocomplete") &&
              !active?.closest(".cell-editor-container")
            ) {
              onCommit();
            }
          }
        }, 150);
        return;
      }
      onCommit();
    },
    [editingValue, onCommit],
  );

  // F4 toggle absolute/relative reference (A1 -> $A$1 -> A$1 -> $A1 -> A1)
  const toggleAbsoluteReference = useCallback(() => {
    if (!editingValue.startsWith("=")) return;

    const pos = cursorPos;
    // Match cell references including $ markers
    const refRegex = /(\$?)([A-Z]+)(\$?)(\d+)/gi;
    let match;
    let foundRef: {
      start: number;
      end: number;
      col$: boolean;
      col: string;
      row$: boolean;
      row: string;
    } | null = null;

    while ((match = refRegex.exec(editingValue)) !== null) {
      // Check if cursor is within or immediately after this reference
      if (pos >= match.index && pos <= match.index + match[0].length) {
        foundRef = {
          start: match.index,
          end: match.index + match[0].length,
          col$: match[1] === "$",
          col: match[2],
          row$: match[3] === "$",
          row: match[4],
        };
        break;
      }
    }

    if (!foundRef) return;

    // Cycle through: relative -> both absolute -> row absolute -> col absolute -> relative
    let newRef: string;
    if (!foundRef.col$ && !foundRef.row$) {
      // A1 -> $A$1
      newRef = `$${foundRef.col}$${foundRef.row}`;
    } else if (foundRef.col$ && foundRef.row$) {
      // $A$1 -> A$1
      newRef = `${foundRef.col}$${foundRef.row}`;
    } else if (!foundRef.col$ && foundRef.row$) {
      // A$1 -> $A1
      newRef = `$${foundRef.col}${foundRef.row}`;
    } else {
      // $A1 -> A1
      newRef = `${foundRef.col}${foundRef.row}`;
    }

    const newValue =
      editingValue.substring(0, foundRef.start) +
      newRef +
      editingValue.substring(foundRef.end);
    onValueChange(newValue);

    // Keep cursor at the end of the reference
    const newCursorPos = foundRef.start + newRef.length;
    setCursorPos(newCursorPos);
    onCursorChange?.(newCursorPos);

    // Update input cursor position after state update
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.setSelectionRange(newCursorPos, newCursorPos);
      }
    }, 0);
  }, [editingValue, cursorPos, onValueChange, onCursorChange]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // F4 toggles absolute/relative reference
    if (e.key === "F4") {
      e.preventDefault();
      toggleAbsoluteReference();
      return;
    }

    // Handle autocomplete navigation
    if (suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
        return;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
        return;
      } else if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        handleSelectFunction(suggestions[selectedIndex]);
        return;
      } else if (e.key === "Escape") {
        setSuggestions([]);
        return;
      }
    }

    if (e.key === "Enter") {
      setIsExpanded(false);
      onCommit();
      e.preventDefault();
    } else if (e.key === "Escape") {
      handleCancel();
      e.preventDefault();
    }
  };

  // Render formula with colored references
  const renderHighlightedFormula = () => {
    if (!isFormula || formulaRefs.length === 0) {
      return <span>{displayValue || "\u00A0"}</span>;
    }

    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    const sortedRefs = [...formulaRefs].sort((a, b) => a.start - b.start);

    for (const ref of sortedRefs) {
      if (ref.start > lastIndex) {
        parts.push(
          <span key={`text-${lastIndex}`}>
            {displayValue.substring(lastIndex, ref.start)}
          </span>,
        );
      }
      parts.push(
        <span
          key={`ref-${ref.start}`}
          style={{ color: ref.color, fontWeight: 600 }}
        >
          {ref.text}
        </span>,
      );
      lastIndex = ref.end;
    }

    if (lastIndex < displayValue.length) {
      parts.push(
        <span key={`text-${lastIndex}`}>
          {displayValue.substring(lastIndex)}
        </span>,
      );
    }

    return parts;
  };

  // Get grouped functions for dropdown
  const groupedFunctions = React.useMemo(() => {
    const fns = getAllFunctions();
    const grouped: Record<string, FunctionDef[]> = {};
    for (const fn of fns) {
      const cat = fn.category || "Other";
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(fn);
    }
    return grouped;
  }, []);

  return (
    <div className={`formula-bar ${isExpanded ? "expanded" : ""}`}>
      {/* Name Box (cell address) */}
      <div
        className={`formula-bar-address ${isEditing && isFormula ? "formula-mode" : ""} ${validationError ? "has-error" : ""}`}
        title="Name Box"
      >
        {cellAddress}
      </div>

      <div className="formula-bar-separator" />

      {/* fx button / function insert */}
      <div style={{ position: "relative" }} ref={fnDropdownRef}>
        <div
          className={`formula-bar-fx ${isEditing && isFormula ? "formula-mode" : ""} ${validationError ? "has-error" : ""}`}
          onClick={() => setShowFnDropdown(!showFnDropdown)}
          title="Insert Function"
        >
          <FunctionSquare size={16} />
        </div>
        {showFnDropdown && (
          <div className="formula-bar-fn-dropdown">
            {Object.entries(groupedFunctions).map(([category, fns]) => (
              <div key={category}>
                <div className="formula-bar-fn-category">{category}</div>
                {fns.slice(0, 5).map((fn) => (
                  <div
                    key={fn.name}
                    className="formula-bar-fn-item"
                    onClick={() => handleInsertFunction(fn)}
                  >
                    <span className="formula-bar-fn-name">{fn.name}</span>
                    <span className="formula-bar-fn-desc">
                      {fn.description}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Input wrapper with actions */}
      <div
        className={`formula-bar-input-wrapper ${validationError ? "has-error" : ""}`}
        ref={wrapperRef}
      >
        <div className="formula-bar-input-container">
          {/* Highlight layer for colored references */}
          <div className="formula-bar-highlight">
            {renderHighlightedFormula()}
          </div>
          {/* Actual input */}
          <input
            ref={inputRef}
            className={`formula-bar-input ${isFormula ? "has-highlights" : ""}`}
            value={displayValue}
            placeholder="Enter value or formula (start with =)"
            onChange={(e) => {
              onValueChange(e.target.value);
              handleSelectionChange();
            }}
            onFocus={() => {
              setHasFocus(true);
              onStartEdit();
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={handleSelectionChange}
            onClick={handleSelectionChange}
            onSelect={handleSelectionChange}
            onBlur={handleBlur}
          />
          {/* Autocomplete dropdown */}
          {suggestions.length > 0 && (
            <FormulaAutocomplete
              suggestions={suggestions}
              selectedIndex={selectedIndex}
              onSelect={handleSelectFunction}
              onNavigate={(delta) =>
                setSelectedIndex((prev) =>
                  Math.max(0, Math.min(suggestions.length - 1, prev + delta)),
                )
              }
              position={{ top: 40, left: 0 }}
            />
          )}
          {/* Parameter hints */}
          {paramHint && suggestions.length === 0 && !validationError && (
            <ParameterHint
              fn={paramHint.fn}
              paramIndex={paramHint.paramIndex}
              position={{ top: 40, left: 0 }}
            />
          )}
          {/* Validation error tooltip */}
          {validationError && (
            <div
              className="formula-validation-error"
              style={{ top: 40, left: 0 }}
            >
              <span className="error-icon">!</span>
              <span className="error-message">{validationError}</span>
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="formula-bar-actions">
          {isEditing && (
            <>
              <button
                className="formula-bar-action-btn cancel"
                onClick={handleCancel}
                title="Cancel (Esc)"
              >
                <X size={16} />
              </button>
              <button
                className="formula-bar-action-btn confirm"
                onClick={() => {
                  setIsExpanded(false);
                  onCommit();
                }}
                title="Confirm (Enter)"
              >
                <Check size={16} />
              </button>
            </>
          )}
          {/* Expand/collapse button for long formulas */}
          {(displayValue.length > 50 || isExpanded) && (
            <button
              className="formula-bar-action-btn expand"
              onClick={() => setIsExpanded(!isExpanded)}
              title={isExpanded ? "Collapse" : "Expand"}
            >
              {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
