import React from "react";
import { Element, Point } from "./types";

interface MinimapProps {
  elements: Element[];
  zoom: number;
  pan: Point;
  onPanChange: (pan: Point) => void;
  canvasWidth: number;
  canvasHeight: number;
}

const styles = {
  container: {
    position: "absolute" as const,
    bottom: "48px",
    right: "16px",
    background: "#ffffff",
    borderRadius: "8px",
    boxShadow:
      "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)",
    padding: "12px",
    zIndex: 50,
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  } as React.CSSProperties,
  header: {
    marginBottom: "8px",
    fontSize: "11px",
    fontWeight: 500,
    color: "#374151",
  } as React.CSSProperties,
  canvas: {
    border: "1px solid #e5e7eb",
    borderRadius: "4px",
    cursor: "pointer",
    background: "#f9fafb",
    display: "block",
  } as React.CSSProperties,
  footer: {
    marginTop: "8px",
    fontSize: "11px",
    color: "#6b7280",
  } as React.CSSProperties,
};

export default function Minimap({
  elements,
  zoom,
  pan,
  onPanChange,
  canvasWidth,
  canvasHeight,
}: MinimapProps) {
  const minimapSize = 180;

  // Calculate bounds of all elements
  const getBounds = () => {
    if (elements.length === 0) {
      return { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    elements.forEach((el) => {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + (el.width || 100));
      maxY = Math.max(maxY, el.y + (el.height || 100));
    });

    // Add padding around content
    const padding = 100;
    return {
      minX: minX - padding,
      minY: minY - padding,
      maxX: maxX + padding,
      maxY: maxY + padding,
    };
  };

  const bounds = getBounds();
  const contentWidth = bounds.maxX - bounds.minX;
  const contentHeight = bounds.maxY - bounds.minY;
  const scale = Math.min(
    minimapSize / contentWidth,
    minimapSize / contentHeight,
  );

  // Calculate viewport rectangle in minimap space
  const viewportWidth = canvasWidth / zoom;
  const viewportHeight = canvasHeight / zoom;
  const viewportX = (-pan.x / zoom - bounds.minX) * scale;
  const viewportY = (-pan.y / zoom - bounds.minY) * scale;
  const viewportW = viewportWidth * scale;
  const viewportH = viewportHeight * scale;

  const handleMinimapClick = (e: React.MouseEvent<SVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Convert minimap coords to canvas coords
    const canvasX = (x / scale + bounds.minX) * zoom;
    const canvasY = (y / scale + bounds.minY) * zoom;

    // Center the viewport on the clicked point
    const newPanX = -canvasX + canvasWidth / 2;
    const newPanY = -canvasY + canvasHeight / 2;

    onPanChange({ x: newPanX, y: newPanY });
  };

  return (
    <div style={styles.container}>
      <div style={styles.header}>Minimap - {Math.round(zoom * 100)}%</div>
      <svg
        width={minimapSize}
        height={minimapSize}
        style={styles.canvas}
        onClick={handleMinimapClick}
      >
        {/* Elements */}
        {elements.map((el) => {
          const x = (el.x - bounds.minX) * scale;
          const y = (el.y - bounds.minY) * scale;
          const w = (el.width || 100) * scale;
          const h = (el.height || 100) * scale;

          if (el.type === "box" || el.type === "frame") {
            return (
              <rect
                key={el.id}
                x={x}
                y={y}
                width={w}
                height={h}
                fill="#93c5fd"
                stroke="#3b82f6"
                strokeWidth="0.5"
                rx="1"
              />
            );
          } else if (el.type === "arrow") {
            // Simplified arrow representation
            return (
              <line
                key={el.id}
                x1={x}
                y1={y}
                x2={x + w}
                y2={y + h}
                stroke="#3b82f6"
                strokeWidth="1"
              />
            );
          } else if (el.type === "drawing") {
            return (
              <circle
                key={el.id}
                cx={x + w / 2}
                cy={y + h / 2}
                r={Math.min(w, h) / 2}
                fill="#93c5fd"
                stroke="#3b82f6"
                strokeWidth="0.5"
              />
            );
          }
          return null;
        })}

        {/* Viewport indicator */}
        <rect
          x={Math.max(0, Math.min(viewportX, minimapSize - viewportW))}
          y={Math.max(0, Math.min(viewportY, minimapSize - viewportH))}
          width={Math.min(viewportW, minimapSize)}
          height={Math.min(viewportH, minimapSize)}
          fill="rgba(59, 130, 246, 0.1)"
          stroke="#3b82f6"
          strokeWidth="2"
          strokeDasharray="4 2"
          pointerEvents="none"
        />
      </svg>

      <div style={styles.footer}>Click to navigate</div>
    </div>
  );
}
