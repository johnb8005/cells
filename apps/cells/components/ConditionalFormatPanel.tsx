import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Italic,
  PaintBucket,
  Plus,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import {
  deleteRule,
  draftRule,
  getRules,
  moveRule,
  saveRule,
} from "../engine/conditionalFormatOps";
import {
  SCALE_PRESETS,
  STYLE_PRESETS,
  conditionReady,
  describeRule,
  parseRangeText,
  rangeToText,
} from "../engine/conditionalFormat";
import { CONDITION_LABELS, conditionArity } from "../engine/sortFilter";
import { overlaps } from "../engine/merges";
import type {
  ColorScaleRule,
  ConditionalRule,
  ConditionalStyle,
  FilterConditionType,
  SingleColorRule,
} from "../engine/types";
import "./ConditionalFormatPanel.css";

type Listener = () => void;

/** Open/closed state of the panel, shared by the Format menu and the app. */
class ConditionalPanelState {
  open = false;
  private listeners = new Set<Listener>();
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private set(open: boolean) {
    this.open = open;
    this.listeners.forEach((l) => l());
    // The grid shrinks or grows beside the panel
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
  }
  show() {
    this.set(true);
  }
  close() {
    this.set(false);
  }
}

export const conditionalPanel = new ConditionalPanelState();

/** Re-render on panel open/close. */
export function useConditionalPanelOpen(): boolean {
  const [, setVersion] = useState(0);
  useEffect(
    () => conditionalPanel.subscribe(() => setVersion((v) => v + 1)),
    [],
  );
  return conditionalPanel.open;
}

const CONDITION_ORDER: FilterConditionType[] = [
  "notEmpty",
  "empty",
  "textContains",
  "textNotContains",
  "textStartsWith",
  "textEndsWith",
  "textIs",
  "gt",
  "gte",
  "lt",
  "lte",
  "eq",
  "neq",
  "between",
  "notBetween",
];

function RulePreview({ rule }: { rule: ConditionalRule }) {
  if (rule.kind === "scale") {
    const stops = [rule.minColor, rule.midColor, rule.maxColor].filter(Boolean);
    return (
      <span
        className="cf-preview"
        style={{ background: `linear-gradient(90deg, ${stops.join(", ")})` }}
      />
    );
  }
  return <StyleSample style={rule.style} className="cf-preview" />;
}

function StyleSample({
  style,
  className,
}: {
  style: ConditionalStyle;
  className?: string;
}) {
  return (
    <span
      className={className}
      style={{
        background: style.backgroundColor ?? "transparent",
        color: style.textColor,
        fontWeight: style.bold ? 700 : undefined,
        fontStyle: style.italic ? "italic" : undefined,
      }}
    >
      123
    </span>
  );
}

const sameStyle = (a: ConditionalStyle, b: ConditionalStyle) =>
  !!a.bold === !!b.bold &&
  !!a.italic === !!b.italic &&
  a.textColor === b.textColor &&
  a.backgroundColor === b.backgroundColor;

/**
 * Format > Conditional formatting: a panel at the right of the grid, like
 * Google Sheets. Lists the sheet's rules; adding or editing one previews it
 * on the grid as you go, and Done saves it as one undo step.
 */
export function ConditionalFormatPanel() {
  const open = useConditionalPanelOpen();
  const [, setStoreVersion] = useState(0);
  const [draft, setDraft] = useState<ConditionalRule | null>(null);
  const [rangeText, setRangeText] = useState("");
  // The rules as they were before editing started, put back on Cancel
  const original = useRef<ConditionalRule[] | null>(null);

  useEffect(() => store.subscribe(() => setStoreVersion((v) => v + 1)), []);

  // Opening the panel: edit a new rule for the selection, unless the
  // selection already has rules (then list them)
  useEffect(() => {
    if (!open) {
      stopEditing(false);
      return;
    }
    const range = selection.getEffectiveRange();
    const touching = getRules().some((r) => overlaps(r.range, range));
    if (!touching) startEditing(draftRule(range));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Switching tabs ends editing (the draft belongs to the old tab)
  const sheetId = store.getActiveSheet().id;
  const editingSheet = useRef(sheetId);
  useEffect(() => {
    if (editingSheet.current !== sheetId) {
      // Drop the unsaved preview from the tab it was on
      const before = original.current;
      const old = store
        .getWorkbook()
        .sheets.find((s) => s.id === editingSheet.current);
      if (before && old) {
        old.conditionalFormats = before.length ? before : undefined;
      }
      original.current = null;
      setDraft(null);
    }
    editingSheet.current = sheetId;
  }, [sheetId]);

  if (!open) return null;

  function preview(rule: ConditionalRule) {
    const base = original.current ?? getRules();
    const exists = base.some((r) => r.id === rule.id);
    store.setConditionalRules(
      exists ? base.map((r) => (r.id === rule.id ? rule : r)) : [...base, rule],
    );
  }

  function startEditing(rule: ConditionalRule) {
    original.current = getRules();
    setDraft(rule);
    setRangeText(rangeToText(rule.range));
    preview(rule);
  }

  function update(rule: ConditionalRule) {
    setDraft(rule);
    preview(rule);
  }

  function stopEditing(save: boolean) {
    if (original.current) {
      // Put the rules back as they were, then save as one undo step
      store.setConditionalRules(original.current);
      if (save && draft) saveRule(draft);
    }
    original.current = null;
    setDraft(null);
  }

  const rules = getRules();
  const rangeValid = !!parseRangeText(rangeText);

  return (
    <aside className="cf-panel" aria-label="Conditional format rules">
      <div className="cf-header">
        <h2>Conditional format rules</h2>
        <button
          className="cf-icon-button"
          aria-label="Close"
          onClick={() => conditionalPanel.close()}
        >
          <X size={18} />
        </button>
      </div>

      {draft ? (
        <RuleEditor
          draft={draft}
          rangeText={rangeText}
          rangeValid={rangeValid}
          onRangeText={(text) => {
            setRangeText(text);
            const range = parseRangeText(text);
            if (range) update({ ...draft, range });
          }}
          onChange={update}
          onCancel={() => stopEditing(false)}
          onDone={() => stopEditing(true)}
        />
      ) : (
        <div className="cf-list">
          {rules.length === 0 && (
            <p className="cf-empty">No rules on this sheet yet.</p>
          )}
          {rules.map((rule, i) => (
            <div className="cf-rule" key={rule.id}>
              <button
                className="cf-rule-main"
                onClick={() => startEditing(structuredClone(rule))}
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
              <div className="cf-rule-actions">
                <button
                  className="cf-icon-button"
                  aria-label="Move rule up"
                  disabled={i === 0}
                  onClick={() => moveRule(rule.id, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  className="cf-icon-button"
                  aria-label="Move rule down"
                  disabled={i === rules.length - 1}
                  onClick={() => moveRule(rule.id, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  className="cf-icon-button"
                  aria-label="Delete rule"
                  onClick={() => deleteRule(rule.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          <button
            className="cf-add"
            onClick={() =>
              startEditing(draftRule(selection.getEffectiveRange()))
            }
          >
            <Plus size={16} />
            Add another rule
          </button>
          {rules.length > 1 && (
            <p className="cf-hint">
              When rules overlap, the one higher in the list wins.
            </p>
          )}
        </div>
      )}
    </aside>
  );
}

function RuleEditor({
  draft,
  rangeText,
  rangeValid,
  onRangeText,
  onChange,
  onCancel,
  onDone,
}: {
  draft: ConditionalRule;
  rangeText: string;
  rangeValid: boolean;
  onRangeText: (text: string) => void;
  onChange: (rule: ConditionalRule) => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const switchKind = (kind: ConditionalRule["kind"]) => {
    if (kind === draft.kind) return;
    const fresh = draftRule(draft.range, kind);
    onChange({ ...fresh, id: draft.id });
  };
  const ready =
    rangeValid && (draft.kind === "scale" || conditionReady(draft.condition));

  return (
    <div
      className="cf-editor"
      onKeyDown={(e) => {
        // Typing here must not reach the grid's shortcuts
        e.stopPropagation();
        if (e.key === "Escape") onCancel();
      }}
    >
      <div className="cf-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={draft.kind === "single"}
          className={draft.kind === "single" ? "active" : ""}
          onClick={() => switchKind("single")}
        >
          Single color
        </button>
        <button
          role="tab"
          aria-selected={draft.kind === "scale"}
          className={draft.kind === "scale" ? "active" : ""}
          onClick={() => switchKind("scale")}
        >
          Color scale
        </button>
      </div>

      <label className="cf-label" htmlFor="cf-range">
        Apply to range
      </label>
      <input
        id="cf-range"
        className={`cf-input${rangeValid ? "" : " invalid"}`}
        value={rangeText}
        spellCheck={false}
        onChange={(e) => onRangeText(e.target.value.toUpperCase())}
        aria-invalid={!rangeValid}
      />
      {!rangeValid && <div className="cf-error">Enter a range like A1:B10</div>}

      {draft.kind === "single" ? (
        <SingleColorEditor rule={draft} onChange={onChange} />
      ) : (
        <ColorScaleEditor rule={draft} onChange={onChange} />
      )}

      <div className="cf-actions">
        <button className="cf-button" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="cf-button primary"
          disabled={!ready}
          onClick={onDone}
        >
          Done
        </button>
      </div>
    </div>
  );
}

function SingleColorEditor({
  rule,
  onChange,
}: {
  rule: SingleColorRule;
  onChange: (rule: ConditionalRule) => void;
}) {
  const { condition, style } = rule;
  const arity = conditionArity(condition.type);
  const setStyle = (next: ConditionalStyle) =>
    onChange({ ...rule, style: next });
  const toggle = (key: "bold" | "italic") =>
    setStyle({ ...style, [key]: style[key] ? undefined : true });

  return (
    <>
      <label className="cf-label" htmlFor="cf-condition">
        Format cells if…
      </label>
      <select
        id="cf-condition"
        className="cf-input"
        value={condition.type}
        onChange={(e) =>
          onChange({
            ...rule,
            condition: {
              ...condition,
              type: e.target.value as FilterConditionType,
            },
          })
        }
      >
        {CONDITION_ORDER.map((type) => (
          <option key={type} value={type}>
            {CONDITION_LABELS[type]}
          </option>
        ))}
      </select>
      {arity >= 1 && (
        <input
          className="cf-input"
          aria-label="Value"
          placeholder="Value or number"
          value={condition.value ?? ""}
          onChange={(e) =>
            onChange({
              ...rule,
              condition: { ...condition, value: e.target.value },
            })
          }
        />
      )}
      {arity === 2 && (
        <input
          className="cf-input"
          aria-label="Second value"
          placeholder="And…"
          value={condition.value2 ?? ""}
          onChange={(e) =>
            onChange({
              ...rule,
              condition: { ...condition, value2: e.target.value },
            })
          }
        />
      )}

      <div className="cf-label">Formatting style</div>
      <div className="cf-presets" role="radiogroup" aria-label="Preset styles">
        {STYLE_PRESETS.map((preset, i) => (
          <button
            key={i}
            role="radio"
            aria-checked={sameStyle(preset, style)}
            aria-label={`Preset style ${i + 1}`}
            className={`cf-preset${sameStyle(preset, style) ? " active" : ""}`}
            onClick={() => setStyle({ ...preset })}
          >
            <StyleSample style={preset} />
          </button>
        ))}
      </div>
      <div className="cf-style-row">
        <button
          className={`cf-toggle${style.bold ? " active" : ""}`}
          aria-label="Bold"
          aria-pressed={!!style.bold}
          onClick={() => toggle("bold")}
        >
          <Bold size={16} />
        </button>
        <button
          className={`cf-toggle${style.italic ? " active" : ""}`}
          aria-label="Italic"
          aria-pressed={!!style.italic}
          onClick={() => toggle("italic")}
        >
          <Italic size={16} />
        </button>
        <label className="cf-color" title="Text color">
          <Type size={16} />
          <input
            type="color"
            aria-label="Text color"
            value={style.textColor ?? "#000000"}
            onChange={(e) => setStyle({ ...style, textColor: e.target.value })}
          />
        </label>
        <label className="cf-color" title="Fill color">
          <PaintBucket size={16} />
          <input
            type="color"
            aria-label="Fill color"
            value={style.backgroundColor ?? "#ffffff"}
            onChange={(e) =>
              setStyle({ ...style, backgroundColor: e.target.value })
            }
          />
        </label>
        <StyleSample style={style} className="cf-sample" />
      </div>
    </>
  );
}

function ColorScaleEditor({
  rule,
  onChange,
}: {
  rule: ColorScaleRule;
  onChange: (rule: ConditionalRule) => void;
}) {
  const stopsOf = (r: {
    minColor: string;
    midColor?: string;
    maxColor: string;
  }) => [r.minColor, r.midColor, r.maxColor].filter(Boolean).join(", ");
  const color = (
    key: "minColor" | "midColor" | "maxColor",
    label: string,
    fallback: string,
  ) => (
    <label className="cf-scale-stop">
      <span>{label}</span>
      <input
        type="color"
        aria-label={`${label} color`}
        value={rule[key] ?? fallback}
        onChange={(e) => onChange({ ...rule, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <>
      <div className="cf-label">Preview</div>
      <div
        className="cf-scale-preview"
        style={{ background: `linear-gradient(90deg, ${stopsOf(rule)})` }}
      />
      <div className="cf-presets" role="radiogroup" aria-label="Preset scales">
        {SCALE_PRESETS.map((preset, i) => {
          const active = stopsOf(preset) === stopsOf(rule);
          return (
            <button
              key={i}
              role="radio"
              aria-checked={active}
              aria-label={`Preset scale ${i + 1}`}
              className={`cf-preset${active ? " active" : ""}`}
              onClick={() =>
                onChange({ ...rule, midColor: undefined, ...preset })
              }
            >
              <span
                className="cf-preset-scale"
                style={{
                  background: `linear-gradient(90deg, ${stopsOf(preset)})`,
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="cf-scale-stops">
        {color("minColor", "Lowest", "#ffffff")}
        {rule.midColor !== undefined && color("midColor", "Middle", "#ffd666")}
        {color("maxColor", "Highest", "#57bb8a")}
      </div>
      <label className="cf-check">
        <input
          type="checkbox"
          checked={rule.midColor !== undefined}
          onChange={(e) =>
            onChange({
              ...rule,
              midColor: e.target.checked ? "#ffd666" : undefined,
            })
          }
        />
        Add a middle color
      </label>
    </>
  );
}
