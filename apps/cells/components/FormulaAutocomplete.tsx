import React, { useEffect, useRef, useCallback } from "react";
import { FunctionDef } from "../engine/functions";
import "./FormulaAutocomplete.css";

interface FormulaAutocompleteProps {
  suggestions: FunctionDef[];
  selectedIndex: number;
  onSelect: (fn: FunctionDef) => void;
  onNavigate: (delta: number) => void;
  position?: { top: number; left: number };
}

export function FormulaAutocomplete({
  suggestions,
  selectedIndex,
  onSelect,
  onNavigate,
  position,
}: FormulaAutocompleteProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLDivElement>(null);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedRef.current) {
      selectedRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  if (suggestions.length === 0) return null;

  const style = position ? { top: position.top, left: position.left } : {};

  return (
    <div
      className="formula-autocomplete"
      style={style}
      ref={listRef}
      onMouseDown={(e) => e.preventDefault()} // Prevent blur on input
    >
      {suggestions.map((fn, index) => (
        <div
          key={fn.name}
          ref={index === selectedIndex ? selectedRef : null}
          className={`autocomplete-item ${index === selectedIndex ? "selected" : ""}`}
          onMouseDown={(e) => {
            e.preventDefault(); // Prevent blur
            onSelect(fn);
          }}
          onMouseEnter={() => onNavigate(index - selectedIndex)}
        >
          <div className="autocomplete-name">{fn.name}</div>
          <div className="autocomplete-description">{fn.description}</div>
        </div>
      ))}
    </div>
  );
}

interface ParameterHintProps {
  fn: FunctionDef;
  paramIndex: number;
  position?: { top: number; left: number };
}

export function ParameterHint({
  fn,
  paramIndex,
  position,
}: ParameterHintProps) {
  const style = position ? { top: position.top, left: position.left } : {};

  return (
    <div className="parameter-hint" style={style}>
      <div className="parameter-hint-header">
        <span className="parameter-hint-name">{fn.name}</span>
        <span className="parameter-hint-category">{fn.category}</span>
      </div>
      <div className="parameter-hint-syntax">
        {fn.params.map((param, i) => (
          <span key={param.name}>
            {i > 0 && ", "}
            <span
              className={
                i === paramIndex
                  ? "current-param"
                  : param.optional
                    ? "optional-param"
                    : ""
              }
            >
              {param.optional ? `[${param.name}]` : param.name}
            </span>
          </span>
        ))}
      </div>
      {fn.params[paramIndex] && (
        <div className="parameter-hint-description">
          <strong>{fn.params[paramIndex].name}:</strong>{" "}
          {fn.params[paramIndex].description}
          {fn.params[paramIndex].optional && " (optional)"}
        </div>
      )}
      {fn.example && (
        <div className="parameter-hint-example">
          Example: <code>{fn.example}</code>
        </div>
      )}
      <div className="parameter-hint-shortcuts">
        <span>
          <kbd>F4</kbd> toggle $
        </span>
        <span>
          <kbd>Tab</kbd> next cell
        </span>
        <span>
          <kbd>Enter</kbd> confirm
        </span>
      </div>
    </div>
  );
}
