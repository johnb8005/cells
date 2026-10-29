import React from "react";
import { Element, BoxData, ArrowData, DrawingData, FrameData } from "./types";

interface PropertiesPanelProps {
  elements: Element[];
  onUpdate: (id: string, updates: Partial<Element>) => void;
}

const styles = {
  panel: {
    position: "absolute" as const,
    right: "16px",
    top: "80px",
    width: "240px",
    background: "#ffffff",
    borderRadius: "8px",
    boxShadow:
      "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)",
    padding: "16px",
    zIndex: 50,
    maxHeight: "70vh",
    overflowY: "auto" as const,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: "13px",
  } as React.CSSProperties,
  title: {
    fontWeight: 600,
    fontSize: "13px",
    marginBottom: "16px",
    color: "#1f2937",
  } as React.CSSProperties,
  section: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "12px",
  } as React.CSSProperties,
  label: {
    display: "block",
    fontSize: "12px",
    fontWeight: 500,
    marginBottom: "4px",
    color: "#374151",
  } as React.CSSProperties,
  labelSmall: {
    display: "block",
    fontSize: "11px",
    fontWeight: 500,
    marginBottom: "4px",
    color: "#6b7280",
  } as React.CSSProperties,
  input: {
    width: "100%",
    padding: "6px 8px",
    border: "1px solid #d1d5db",
    borderRadius: "4px",
    fontSize: "13px",
    outline: "none",
    boxSizing: "border-box" as const,
  } as React.CSSProperties,
  textarea: {
    width: "100%",
    padding: "6px 8px",
    border: "1px solid #d1d5db",
    borderRadius: "4px",
    fontSize: "13px",
    outline: "none",
    resize: "vertical" as const,
    fontFamily: "inherit",
    boxSizing: "border-box" as const,
  } as React.CSSProperties,
  btnGroup: {
    display: "flex",
    gap: "4px",
  } as React.CSSProperties,
  btn: {
    flex: 1,
    padding: "6px 8px",
    border: "1px solid #d1d5db",
    borderRadius: "4px",
    fontSize: "11px",
    background: "white",
    cursor: "pointer",
    color: "#374151",
  } as React.CSSProperties,
  btnActive: {
    background: "#3b82f6",
    color: "white",
    borderColor: "#3b82f6",
  } as React.CSSProperties,
  range: {
    width: "100%",
  } as React.CSSProperties,
  colorInput: {
    width: "100%",
    height: "28px",
    borderRadius: "4px",
    cursor: "pointer",
    border: "1px solid #d1d5db",
    padding: "2px",
    boxSizing: "border-box" as const,
  } as React.CSSProperties,
  grid2: {
    display: "grid",
    gridTemplateColumns: "repeat(2, 1fr)",
    gap: "8px",
  } as React.CSSProperties,
  grid3: {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "8px",
  } as React.CSSProperties,
  info: {
    fontSize: "13px",
    color: "#4b5563",
  } as React.CSSProperties,
  hint: {
    fontSize: "11px",
    color: "#9ca3af",
  } as React.CSSProperties,
};

export default function PropertiesPanel({
  elements,
  onUpdate,
}: PropertiesPanelProps) {
  if (elements.length === 0) return null;

  // Single element selected
  if (elements.length === 1) {
    const element = elements[0];

    if (element.type === "box") {
      return <BoxProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === "frame") {
      return <FrameProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === "arrow") {
      return <ArrowProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === "drawing") {
      return <DrawingProperties element={element} onUpdate={onUpdate} />;
    }
  }

  // Multiple elements selected
  return <MultipleSelectionProperties elements={elements} />;
}

function BoxProperties({
  element,
  onUpdate,
}: {
  element: Element;
  onUpdate: (id: string, updates: Partial<Element>) => void;
}) {
  const data = element.data as BoxData;

  const updateData = (updates: Partial<BoxData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Box Properties</h3>

      <div style={styles.section}>
        {/* Text */}
        <div>
          <label style={styles.label}>Text</label>
          <textarea
            value={data.text}
            onChange={(e) => updateData({ text: e.target.value })}
            style={styles.textarea}
            rows={3}
          />
        </div>

        {/* Text Alignment */}
        <div>
          <label style={styles.label}>Horizontal Align</label>
          <div style={styles.btnGroup}>
            {(["left", "center", "right"] as const).map((align) => (
              <button
                key={align}
                onClick={() => updateData({ textAlign: align })}
                style={{
                  ...styles.btn,
                  ...((data.textAlign || "center") === align
                    ? styles.btnActive
                    : {}),
                }}
              >
                {align.charAt(0).toUpperCase() + align.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Vertical Alignment */}
        <div>
          <label style={styles.label}>Vertical Align</label>
          <div style={styles.btnGroup}>
            {(["top", "middle", "bottom"] as const).map((align) => (
              <button
                key={align}
                onClick={() => updateData({ verticalAlign: align })}
                style={{
                  ...styles.btn,
                  ...((data.verticalAlign || "middle") === align
                    ? styles.btnActive
                    : {}),
                }}
              >
                {align.charAt(0).toUpperCase() + align.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Font Size */}
        <div>
          <label style={styles.label}>Font Size: {data.fontSize}px</label>
          <input
            type="range"
            min="8"
            max="72"
            value={data.fontSize}
            onChange={(e) => updateData({ fontSize: parseInt(e.target.value) })}
            style={styles.range}
          />
        </div>

        {/* Colors */}
        <div style={styles.grid3}>
          <div>
            <label style={styles.labelSmall}>BG Color</label>
            <input
              type="color"
              value={data.bgColor}
              onChange={(e) => updateData({ bgColor: e.target.value })}
              style={styles.colorInput}
            />
          </div>
          <div>
            <label style={styles.labelSmall}>Text</label>
            <input
              type="color"
              value={data.textColor}
              onChange={(e) => updateData({ textColor: e.target.value })}
              style={styles.colorInput}
            />
          </div>
          <div>
            <label style={styles.labelSmall}>Border</label>
            <input
              type="color"
              value={data.borderColor}
              onChange={(e) => updateData({ borderColor: e.target.value })}
              style={styles.colorInput}
            />
          </div>
        </div>

        {/* Opacity Controls */}
        <div>
          <label style={styles.label}>
            BG Opacity: {Math.round((data.bgOpacity ?? 1) * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="100"
            value={(data.bgOpacity ?? 1) * 100}
            onChange={(e) =>
              updateData({ bgOpacity: parseInt(e.target.value) / 100 })
            }
            style={styles.range}
          />
        </div>

        <div>
          <label style={styles.label}>
            Border Opacity: {Math.round((data.borderOpacity ?? 1) * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="100"
            value={(data.borderOpacity ?? 1) * 100}
            onChange={(e) =>
              updateData({ borderOpacity: parseInt(e.target.value) / 100 })
            }
            style={styles.range}
          />
        </div>

        {/* Border Width */}
        <div>
          <label style={styles.label}>Border Width: {data.borderWidth}px</label>
          <input
            type="range"
            min="0"
            max="10"
            value={data.borderWidth}
            onChange={(e) =>
              updateData({ borderWidth: parseInt(e.target.value) })
            }
            style={styles.range}
          />
        </div>

        {/* Border Radius */}
        <div>
          <label style={styles.label}>
            Border Radius: {data.borderRadius}px
          </label>
          <input
            type="range"
            min="0"
            max="50"
            value={data.borderRadius}
            onChange={(e) =>
              updateData({ borderRadius: parseInt(e.target.value) })
            }
            style={styles.range}
          />
        </div>

        {/* Size */}
        <div style={styles.grid2}>
          <div>
            <label style={styles.label}>Width</label>
            <input
              type="number"
              value={element.width || 0}
              onChange={(e) =>
                onUpdate(element.id, { width: parseInt(e.target.value) })
              }
              style={styles.input}
            />
          </div>
          <div>
            <label style={styles.label}>Height</label>
            <input
              type="number"
              value={element.height || 0}
              onChange={(e) =>
                onUpdate(element.id, { height: parseInt(e.target.value) })
              }
              style={styles.input}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function FrameProperties({
  element,
  onUpdate,
}: {
  element: Element;
  onUpdate: (id: string, updates: Partial<Element>) => void;
}) {
  const data = element.data as FrameData;

  const updateData = (updates: Partial<FrameData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Frame Properties</h3>

      <div style={styles.section}>
        {/* Title */}
        <div>
          <label style={styles.label}>Title</label>
          <input
            type="text"
            value={data.title}
            onChange={(e) => updateData({ title: e.target.value })}
            style={styles.input}
          />
        </div>

        {/* Colors */}
        <div style={styles.grid2}>
          <div>
            <label style={styles.labelSmall}>BG Color</label>
            <input
              type="color"
              value={data.bgColor}
              onChange={(e) => updateData({ bgColor: e.target.value })}
              style={styles.colorInput}
            />
          </div>
          <div>
            <label style={styles.labelSmall}>Border</label>
            <input
              type="color"
              value={data.borderColor}
              onChange={(e) => updateData({ borderColor: e.target.value })}
              style={styles.colorInput}
            />
          </div>
        </div>

        {/* Border Width */}
        <div>
          <label style={styles.label}>Border Width: {data.borderWidth}px</label>
          <input
            type="range"
            min="0"
            max="10"
            value={data.borderWidth}
            onChange={(e) =>
              updateData({ borderWidth: parseInt(e.target.value) })
            }
            style={styles.range}
          />
        </div>

        {/* Size */}
        <div style={styles.grid2}>
          <div>
            <label style={styles.label}>Width</label>
            <input
              type="number"
              value={element.width || 0}
              onChange={(e) =>
                onUpdate(element.id, { width: parseInt(e.target.value) })
              }
              style={styles.input}
            />
          </div>
          <div>
            <label style={styles.label}>Height</label>
            <input
              type="number"
              value={element.height || 0}
              onChange={(e) =>
                onUpdate(element.id, { height: parseInt(e.target.value) })
              }
              style={styles.input}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function ArrowProperties({
  element,
  onUpdate,
}: {
  element: Element;
  onUpdate: (id: string, updates: Partial<Element>) => void;
}) {
  const data = element.data as ArrowData;

  const updateData = (updates: Partial<ArrowData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Arrow Properties</h3>

      <div style={styles.section}>
        {/* Color */}
        <div>
          <label style={styles.label}>Color</label>
          <input
            type="color"
            value={data.color}
            onChange={(e) => updateData({ color: e.target.value })}
            style={styles.colorInput}
          />
        </div>

        {/* Stroke Width */}
        <div>
          <label style={styles.label}>Stroke Width: {data.strokeWidth}px</label>
          <input
            type="range"
            min="1"
            max="10"
            value={data.strokeWidth}
            onChange={(e) =>
              updateData({ strokeWidth: parseInt(e.target.value) })
            }
            style={styles.range}
          />
        </div>
      </div>
    </div>
  );
}

function DrawingProperties({
  element,
  onUpdate,
}: {
  element: Element;
  onUpdate: (id: string, updates: Partial<Element>) => void;
}) {
  const data = element.data as DrawingData;

  const updateData = (updates: Partial<DrawingData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Drawing Properties</h3>

      <div style={styles.section}>
        {/* Color */}
        <div>
          <label style={styles.label}>Color</label>
          <input
            type="color"
            value={data.color}
            onChange={(e) => updateData({ color: e.target.value })}
            style={styles.colorInput}
          />
        </div>

        {/* Stroke Width */}
        <div>
          <label style={styles.label}>Stroke Width: {data.strokeWidth}px</label>
          <input
            type="range"
            min="1"
            max="10"
            value={data.strokeWidth}
            onChange={(e) =>
              updateData({ strokeWidth: parseInt(e.target.value) })
            }
            style={styles.range}
          />
        </div>
      </div>
    </div>
  );
}

function MultipleSelectionProperties({ elements }: { elements: Element[] }) {
  return (
    <div style={styles.panel}>
      <h3 style={styles.title}>Multiple Elements</h3>

      <div style={styles.section}>
        <p style={styles.info}>{elements.length} elements selected</p>
        <p style={styles.hint}>
          Use the toolbar to group, delete, or change layer order
        </p>
      </div>
    </div>
  );
}
