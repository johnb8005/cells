import React, { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Italic,
  Plus,
  SquareDashedMousePointer,
  Trash2,
  X,
} from "lucide-react";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import {
  type NewRule,
  addRule,
  deleteRule,
  getRules,
  moveRule,
  rulesPanel,
  updateRule,
} from "../engine/conditionalFormatOps";
import {
  RULE_CONDITIONS,
  SCALE_PRESETS,
  STYLE_PRESETS,
  describeRule,
} from "../engine/conditionalFormat";
import { conditionArity } from "../engine/sortFilter";
import {
  type CellRange,
  type ColorScale,
  type ConditionalFormatRule,
  type ConditionalStyle,
  type DataBar,
  type FilterConditionType,
  cellAddressToString,
  colToLetter,
  letterToCol,
  parseCellAddress,
} from "../engine/types";
import { normalizeRange } from "../engine/cellOps";
import { MAX_COLS, MAX_ROWS } from "./Grid/layout";
import "./ConditionalFormatPanel.css";

/** A range as typed in the panel: A1:B10, or whole columns / rows (B:D, 2:5). */
export function rangeToText(range: CellRange): string {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  if (minRow === 0 && maxRow >= MAX_ROWS - 1) {
    return `${colToLetter(minCol)}:${colToLetter(maxCol)}`;
  }
  const a = cellAddressToString(minRow, minCol);
  const b = cellAddressToString(maxRow, maxCol);
  return a === b ? a : `${a}:${b}`;
}

export function parseRangeText(text: string): CellRange | null {
  const [a, b = a, extra] = text.replace(/\$/g, "").trim().split(":");
  if (extra !== undefined || !a) return null;
  if (/^[A-Z]{1,3}$/i.test(a) && /^[A-Z]{1,3}$/i.test(b)) {
    const c1 = letterToCol(a.toUpperCase());
    const c2 = letterToCol(b.toUpperCase());
    if (Math.max(c1, c2) >= MAX_COLS) return null;
    return { start: { row: 0, col: c1 }, end: { row: MAX_ROWS - 1, col: c2 } };
  }
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const r1 = Number(a) - 1;
    const r2 = Number(b) - 1;
    if (Math.min(r1, r2) < 0) return null;
    return { start: { row: r1, col: 0 }, end: { row: r2, col: MAX_COLS - 1 } };
  }
  const start = parseCellAddress(a);
  const end = parseCellAddress(b);
  if (!start || !end || start.row < 0 || end.row < 0) return null;
  const range = { start, end };
  const n = normalizeRange(range);
  return {
    start: { row: n.minRow, col: n.minCol },
    end: { row: n.maxRow, col: n.maxCol },
  };
}

function styleCss(style: ConditionalStyle): React.CSSProperties {
  return {
    background: style.backgroundColor,
    color: style.textColor,
    fontWeight: style.bold ? 700 : undefined,
    fontStyle: style.italic ? "italic" : undefined,
  };
}

function scaleCss(scale: ColorScale): React.CSSProperties {
  const stops = scale.mid
    ? [scale.min, scale.mid, scale.max]
    : [scale.min, scale.max];
  return { background: `linear-gradient(to right, ${stops.join(", ")})` };
}

function sameStyle(a: ConditionalStyle, b: ConditionalStyle): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    (a.textColor ?? "") === (b.textColor ?? "") &&
    (a.backgroundColor ?? "") === (b.backgroundColor ?? "")
  );
}

function barCss(color: string): React.CSSProperties {
  return {
    background: `linear-gradient(to right, ${color}, #ffffff) no-repeat`,
    backgroundSize: "70% 100%",
  };
}

function RulePreview({ rule }: { rule: ConditionalFormatRule }) {
  if (rule.type === "dataBar") {
    return <span className="cf-preview" style={barCss(rule.bar.color)} />;
  }
  return rule.type === "colorScale" ? (
    <span className="cf-preview" style={scaleCss(rule.scale)} />
  ) : (
    <span className="cf-preview" style={styleCss(rule.style)}>
      123
    </span>
  );
}

/**
 * Format > Conditional formatting: Google Sheets' side panel. The list of
 * the sheet's rules, and an editor for one rule (single colour or colour
 * scale). Saving, deleting and reordering are undoable.
 */
export function ConditionalFormatPanel() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const unsubs = [rulesPanel.subscribe(bump), store.subscribe(bump)];
    return () => unsubs.forEach((u) => u());
  }, []);
  useEffect(() => {
    if (!rulesPanel.open) return;
    const onKey = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement;
      if (e.key === "Escape" && !typing) rulesPanel.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rulesPanel.open]);

  if (!rulesPanel.open) return null;
  const rules = getRules();
  const editing =
    rulesPanel.editing === "new"
      ? "new"
      : rules.find((r) => r.id === rulesPanel.editing);

  return (
    <aside className="cf-panel" aria-label="Conditional format rules">
      <header className="cf-header">
        <h2>Conditional format rules</h2>
        <button
          className="cf-icon-button"
          aria-label="Close"
          title="Close"
          onClick={() => rulesPanel.close()}
        >
          <X size={18} />
        </button>
      </header>
      {editing ? (
        <RuleEditor
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? undefined : editing}
          onDone={() => rulesPanel.edit(null)}
          onCancel={() =>
            rules.length ? rulesPanel.edit(null) : rulesPanel.close()
          }
        />
      ) : (
        <div className="cf-body">
          {rules.length === 0 && (
            <p className="cf-empty">No rules on this sheet yet.</p>
          )}
          <ul className="cf-list">
            {rules.map((rule, i) => (
              <li key={rule.id} className="cf-rule">
                <button
                  className="cf-rule-main"
                  onClick={() => rulesPanel.edit(rule.id)}
                  title="Edit rule"
                >
                  <RulePreview rule={rule} />
                  <span className="cf-rule-text">
                    <span className="cf-rule-title">{describeRule(rule)}</span>
                    <span className="cf-rule-range">
                      {rangeToText(rule.range)}
                    </span>
                  </span>
                </button>
                <span className="cf-rule-actions">
                  <button
                    className="cf-icon-button"
                    aria-label="Move rule up"
                    title="Move up (earlier rules win)"
                    disabled={i === 0}
                    onClick={() => moveRule(rule.id, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    className="cf-icon-button"
                    aria-label="Move rule down"
                    title="Move down"
                    disabled={i === rules.length - 1}
                    onClick={() => moveRule(rule.id, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    className="cf-icon-button"
                    aria-label="Delete rule"
                    title="Delete rule"
                    onClick={() => deleteRule(rule.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button className="cf-add" onClick={() => rulesPanel.edit("new")}>
            <Plus size={16} /> Add another rule
          </button>
        </div>
      )}
    </aside>
  );
}

function selectionRangeText(): string {
  return rangeToText(selection.getEffectiveRange());
}

function RuleEditor({
  rule,
  onDone,
  onCancel,
}: {
  rule?: ConditionalFormatRule;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<ConditionalFormatRule["type"]>(
    rule?.type ?? "condition",
  );
  const [rangeText, setRangeText] = useState(
    rule ? rangeToText(rule.range) : selectionRangeText(),
  );
  const [conditionType, setConditionType] = useState<FilterConditionType>(
    rule?.type === "condition" ? rule.condition.type : "gt",
  );
  const [value, setValue] = useState(
    rule?.type === "condition" ? (rule.condition.value ?? "") : "",
  );
  const [value2, setValue2] = useState(
    rule?.type === "condition" ? (rule.condition.value2 ?? "") : "",
  );
  const [style, setStyle] = useState<ConditionalStyle>(
    rule?.type === "condition" ? rule.style : STYLE_PRESETS[0].style,
  );
  const [scale, setScale] = useState<ColorScale>(
    rule?.type === "colorScale" ? rule.scale : SCALE_PRESETS[0].scale,
  );
  const [bar, setBar] = useState<DataBar>(
    rule?.type === "dataBar"
      ? rule.bar
      : { color: "#638ec6", min: { type: "min" }, max: { type: "max" } },
  );

  const range = parseRangeText(rangeText);
  const arity = conditionArity(conditionType);
  const missingValue =
    kind === "condition" &&
    ((arity >= 1 && value.trim() === "") ||
      (arity === 2 && value2.trim() === ""));
  const canSave = !!range && !missingValue;

  const save = () => {
    if (!range || !canSave) return;
    const next: NewRule =
      kind === "condition"
        ? {
            type: "condition",
            range,
            condition: {
              type: conditionType,
              ...(arity >= 1 ? { value: value.trim() } : {}),
              ...(arity === 2 ? { value2: value2.trim() } : {}),
            },
            style,
          }
        : kind === "dataBar"
          ? { type: "dataBar", range, bar }
          : { type: "colorScale", range, scale };
    if (rule) updateRule(rule.id, next);
    else addRule(next);
    onDone();
  };

  const setStyleKey = <K extends keyof ConditionalStyle>(
    key: K,
    v: ConditionalStyle[K] | undefined,
  ) => {
    const next = { ...style };
    if (v === undefined || v === false || v === "") delete next[key];
    else next[key] = v;
    setStyle(next);
  };

  return (
    <form
      className="cf-body cf-editor"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="cf-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={kind === "condition"}
          className={kind === "condition" ? "on" : ""}
          onClick={() => setKind("condition")}
        >
          Single colour
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === "colorScale"}
          className={kind === "colorScale" ? "on" : ""}
          onClick={() => setKind("colorScale")}
        >
          Colour scale
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === "dataBar"}
          className={kind === "dataBar" ? "on" : ""}
          onClick={() => setKind("dataBar")}
        >
          Data bar
        </button>
      </div>

      <label className="cf-label" htmlFor="cf-range">
        Apply to range
      </label>
      <div className="cf-range-row">
        <input
          id="cf-range"
          className={`cf-input${range ? "" : " invalid"}`}
          value={rangeText}
          onChange={(e) => setRangeText(e.target.value)}
          aria-invalid={!range}
          spellCheck={false}
        />
        <button
          type="button"
          className="cf-icon-button"
          title="Use the selected cells"
          aria-label="Use the selected cells"
          onClick={() => setRangeText(selectionRangeText())}
        >
          <SquareDashedMousePointer size={16} />
        </button>
      </div>

      {kind === "condition" ? (
        <>
          <label className="cf-label" htmlFor="cf-condition">
            Format cells if…
          </label>
          <select
            id="cf-condition"
            className="cf-input"
            value={conditionType}
            onChange={(e) =>
              setConditionType(e.target.value as FilterConditionType)
            }
          >
            {RULE_CONDITIONS.map((c) => (
              <option key={c.type} value={c.type}>
                {c.label}
              </option>
            ))}
          </select>
          {arity >= 1 && (
            <input
              className="cf-input"
              placeholder={arity === 2 ? "From" : "Value"}
              aria-label={arity === 2 ? "From" : "Value"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus={!rule}
            />
          )}
          {arity === 2 && (
            <input
              className="cf-input"
              placeholder="To"
              aria-label="To"
              value={value2}
              onChange={(e) => setValue2(e.target.value)}
            />
          )}

          <div className="cf-label">Formatting style</div>
          <div className="cf-swatches">
            {STYLE_PRESETS.map((p) => (
              <button
                type="button"
                key={p.name}
                className={`cf-swatch${sameStyle(p.style, style) ? " on" : ""}`}
                style={styleCss(p.style)}
                title={p.name}
                aria-label={p.name}
                aria-pressed={sameStyle(p.style, style)}
                onClick={() => setStyle(p.style)}
              >
                123
              </button>
            ))}
          </div>
          <div className="cf-style-row">
            <button
              type="button"
              className={`cf-icon-button${style.bold ? " on" : ""}`}
              aria-label="Bold"
              aria-pressed={!!style.bold}
              title="Bold"
              onClick={() => setStyleKey("bold", !style.bold)}
            >
              <Bold size={16} />
            </button>
            <button
              type="button"
              className={`cf-icon-button${style.italic ? " on" : ""}`}
              aria-label="Italic"
              aria-pressed={!!style.italic}
              title="Italic"
              onClick={() => setStyleKey("italic", !style.italic)}
            >
              <Italic size={16} />
            </button>
            <ColorField
              label="Text"
              value={style.textColor}
              fallback="#202124"
              optional
              onChange={(c) => setStyleKey("textColor", c)}
            />
            <ColorField
              label="Fill"
              value={style.backgroundColor}
              fallback="#ffffff"
              optional
              onChange={(c) => setStyleKey("backgroundColor", c)}
            />
          </div>
          <div className="cf-sample" style={styleCss(style)}>
            Sample
          </div>
        </>
      ) : kind === "dataBar" ? (
        <>
          <div className="cf-scale-points">
            <ColorField
              label="Bar"
              value={bar.color}
              fallback="#638ec6"
              onChange={(c) => setBar({ ...bar, color: c ?? "#638ec6" })}
            />
          </div>
          <div className="cf-sample" style={barCss(bar.color)}>
            Longer bars for bigger numbers
          </div>
        </>
      ) : (
        <>
          <div className="cf-label">Preview</div>
          <div className="cf-scales">
            {SCALE_PRESETS.map((p) => (
              <button
                type="button"
                key={p.name}
                className={`cf-scale${
                  p.scale.min === scale.min &&
                  p.scale.max === scale.max &&
                  p.scale.mid === scale.mid
                    ? " on"
                    : ""
                }`}
                style={scaleCss(p.scale)}
                title={p.name}
                aria-label={p.name}
                onClick={() => setScale(p.scale)}
              />
            ))}
          </div>
          <div className="cf-scale-points">
            <ColorField
              label="Min"
              value={scale.min}
              fallback="#ffffff"
              onChange={(c) => setScale({ ...scale, min: c ?? "#ffffff" })}
            />
            <ColorField
              label="Mid"
              value={scale.mid}
              fallback="#ffd666"
              optional
              onChange={(c) => {
                const next = { ...scale, mid: c };
                if (!c) delete next.mid;
                setScale(next);
              }}
            />
            <ColorField
              label="Max"
              value={scale.max}
              fallback="#57bb8a"
              onChange={(c) => setScale({ ...scale, max: c ?? "#57bb8a" })}
            />
          </div>
          <div className="cf-sample cf-sample-scale" style={scaleCss(scale)}>
            Lowest → highest
          </div>
        </>
      )}

      <div className="cf-actions">
        {rule && (
          <button
            type="button"
            className="cf-button cf-danger"
            onClick={() => {
              deleteRule(rule.id);
              onDone();
            }}
          >
            Delete
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="cf-button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="cf-button cf-primary"
          disabled={!canSave}
        >
          Done
        </button>
      </div>
    </form>
  );
}

/** A colour picker with a label; `optional` adds a way to turn it off. */
function ColorField({
  label,
  value,
  fallback,
  optional,
  onChange,
}: {
  label: string;
  value?: string;
  fallback: string;
  optional?: boolean;
  onChange: (color: string | undefined) => void;
}) {
  return (
    <span className={`cf-color${value ? "" : " off"}`}>
      <label>
        <input
          type="color"
          value={value ?? fallback}
          aria-label={`${label} colour`}
          onChange={(e) => onChange(e.target.value)}
        />
        <span>{label}</span>
      </label>
      {optional && value && (
        <button
          type="button"
          className="cf-clear"
          aria-label={`No ${label.toLowerCase()} colour`}
          title="None"
          onClick={() => onChange(undefined)}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}
