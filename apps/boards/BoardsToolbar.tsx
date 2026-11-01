import React, { useState } from "react";
import { Tool } from "./types";
import { Home, Menu } from "lucide-react";

interface ToolbarProps {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDelete: () => void;
  onExportSVG: () => void;
  onExportMermaid: () => void;
  onShowMermaidPreview: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCopy: () => void;
  onPaste: () => void;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasClipboard: boolean;
  onToggleSidebar?: () => void;
  onNavigate?: (path: string) => void;
}

const styles = {
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    padding: "8px 16px",
    background: "var(--toolbar-bg)",
    borderBottom: "1px solid var(--toolbar-border)",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: "13px",
    minHeight: "44px",
    flexShrink: 0,
  } as React.CSSProperties,
  sep: {
    width: "1px",
    height: "24px",
    background: "var(--border-primary)",
    margin: "0 8px",
  } as React.CSSProperties,
  button: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "32px",
    height: "32px",
    padding: "0 8px",
    border: "none",
    background: "transparent",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "13px",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  buttonActive: {
    background: "var(--toolbar-button-active)",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  buttonHover: {
    background: "var(--toolbar-button-hover)",
  } as React.CSSProperties,
  buttonDisabled: {
    color: "var(--text-tertiary)",
    cursor: "not-allowed",
  } as React.CSSProperties,
  btnGroup: {
    display: "flex",
    alignItems: "center",
    background: "var(--bg-tertiary)",
    borderRadius: "4px",
    padding: "2px",
    gap: "2px",
  } as React.CSSProperties,
  zoomText: {
    minWidth: "50px",
    textAlign: "center" as const,
    fontWeight: 500,
    fontSize: "12px",
    padding: "4px 8px",
  } as React.CSSProperties,
  spacer: {
    flex: 1,
  } as React.CSSProperties,
  menuButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 12px",
    border: "none",
    background: "transparent",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "13px",
    color: "var(--text-primary)",
    fontWeight: 500,
  } as React.CSSProperties,
};

// Modern SVG icons
const Icons = {
  select: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path
        d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  box: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect
        x="3"
        y="3"
        width="18"
        height="18"
        rx="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  text: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <polyline
        points="4 7 4 4 20 4 20 7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="9"
        y1="20"
        x2="15"
        y2="20"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="12"
        y1="4"
        x2="12"
        y2="20"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  arrow: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <line
        x1="5"
        y1="12"
        x2="19"
        y2="12"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="12 5 19 12 12 19"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  draw: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path
        d="M12 19l7-7 3 3-7 7-3-3z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M2 2l7.586 7.586" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  frame: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="6"
        y="6"
        width="12"
        height="12"
        rx="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  undo: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z" />
    </svg>
  ),
  redo: () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z" />
    </svg>
  ),
  copy: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect
        x="9"
        y="9"
        width="13"
        height="13"
        rx="2"
        ry="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  paste: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path
        d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="8"
        y="2"
        width="8"
        height="4"
        rx="1"
        ry="1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  zoomIn: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle
        cx="11"
        cy="11"
        r="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="11"
        y1="8"
        x2="11"
        y2="14"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="8"
        y1="11"
        x2="14"
        y2="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  zoomOut: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle
        cx="11"
        cy="11"
        r="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="8"
        y1="11"
        x2="14"
        y2="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  bringToFront: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <polyline
        points="17 11 12 6 7 11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="17 18 12 13 7 18"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  sendToBack: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <polyline
        points="7 13 12 18 17 13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="7 6 12 11 17 6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  group: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect
        x="3"
        y="3"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="14"
        y="3"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="14"
        y="14"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="3"
        y="14"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  ungroup: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect
        x="3"
        y="3"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="14"
        y="14"
        width="7"
        height="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  trash: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <polyline
        points="3 6 5 6 21 6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  download: () => (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path
        d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points="7 10 12 15 17 10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="12"
        y1="15"
        x2="12"
        y2="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

export default function Toolbar({
  tool,
  onToolChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onBringToFront,
  onSendToBack,
  onGroup,
  onUngroup,
  onDelete,
  onExportSVG,
  onUndo,
  onRedo,
  onCopy,
  onPaste,
  canUndo,
  canRedo,
  hasSelection,
  hasClipboard,
  onToggleSidebar,
  onNavigate,
}: ToolbarProps) {
  const [hoveredBtn, setHoveredBtn] = useState<string | null>(null);

  const tools: { id: Tool; label: string; icon: () => React.ReactElement }[] = [
    { id: "select", label: "Select (V)", icon: Icons.select },
    { id: "box", label: "Box (B)", icon: Icons.box },
    { id: "text", label: "Text (T)", icon: Icons.text },
    { id: "arrow", label: "Arrow (A)", icon: Icons.arrow },
    { id: "draw", label: "Draw (D)", icon: Icons.draw },
    { id: "frame", label: "Frame (F)", icon: Icons.frame },
  ];

  const btnStyle = (
    id: string,
    isActive = false,
    disabled = false,
  ): React.CSSProperties => ({
    ...styles.button,
    ...(isActive ? styles.buttonActive : {}),
    ...(hoveredBtn === id && !isActive && !disabled ? styles.buttonHover : {}),
    ...(disabled ? styles.buttonDisabled : {}),
  });

  return (
    <div style={styles.toolbar}>
      {/* Sidebar Toggle */}
      {onToggleSidebar && (
        <>
          <button
            style={btnStyle("menu")}
            onMouseEnter={() => setHoveredBtn("menu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onToggleSidebar}
            title="Toggle Sidebar"
          >
            <Menu size={18} />
          </button>
          <span style={styles.sep} />
        </>
      )}

      {/* Home Button */}
      {onNavigate && (
        <>
          <button
            style={btnStyle("home")}
            onMouseEnter={() => setHoveredBtn("home")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => onNavigate("/")}
            title="Back to Home"
          >
            <Home size={18} />
          </button>
          <span style={styles.sep} />
        </>
      )}

      {/* Drawing Tools */}
      <div style={styles.btnGroup}>
        {tools.map((t) => (
          <button
            key={t.id}
            style={btnStyle(t.id, tool === t.id)}
            onMouseEnter={() => setHoveredBtn(t.id)}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => onToolChange(t.id)}
            title={t.label}
          >
            {t.icon()}
          </button>
        ))}
      </div>

      <span style={styles.sep} />

      {/* Undo/Redo */}
      <button
        style={btnStyle("undo", false, !canUndo)}
        onMouseEnter={() => setHoveredBtn("undo")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onUndo}
        disabled={!canUndo}
        title="Undo (Ctrl+Z)"
      >
        <Icons.undo />
      </button>
      <button
        style={btnStyle("redo", false, !canRedo)}
        onMouseEnter={() => setHoveredBtn("redo")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onRedo}
        disabled={!canRedo}
        title="Redo (Ctrl+Y)"
      >
        <Icons.redo />
      </button>

      <span style={styles.sep} />

      {/* Copy/Paste */}
      <button
        style={btnStyle("copy", false, !hasSelection)}
        onMouseEnter={() => setHoveredBtn("copy")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onCopy}
        disabled={!hasSelection}
        title="Copy (Ctrl+C)"
      >
        <Icons.copy />
      </button>
      <button
        style={btnStyle("paste", false, !hasClipboard)}
        onMouseEnter={() => setHoveredBtn("paste")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onPaste}
        disabled={!hasClipboard}
        title="Paste (Ctrl+V)"
      >
        <Icons.paste />
      </button>

      <span style={styles.sep} />

      {/* Zoom controls */}
      <button
        style={btnStyle("zoomOut")}
        onMouseEnter={() => setHoveredBtn("zoomOut")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onZoomOut}
        title="Zoom Out"
      >
        <Icons.zoomOut />
      </button>
      <button
        style={{ ...btnStyle("zoom"), ...styles.zoomText }}
        onMouseEnter={() => setHoveredBtn("zoom")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onResetZoom}
        title="Reset Zoom (Click)"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        style={btnStyle("zoomIn")}
        onMouseEnter={() => setHoveredBtn("zoomIn")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onZoomIn}
        title="Zoom In"
      >
        <Icons.zoomIn />
      </button>

      {/* Selection-dependent tools */}
      {hasSelection && (
        <>
          <span style={styles.sep} />

          {/* Stack controls */}
          <button
            style={btnStyle("bringToFront")}
            onMouseEnter={() => setHoveredBtn("bringToFront")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onBringToFront}
            title="Bring to Front"
          >
            <Icons.bringToFront />
          </button>
          <button
            style={btnStyle("sendToBack")}
            onMouseEnter={() => setHoveredBtn("sendToBack")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onSendToBack}
            title="Send to Back"
          >
            <Icons.sendToBack />
          </button>

          <span style={styles.sep} />

          {/* Group controls */}
          <button
            style={btnStyle("group")}
            onMouseEnter={() => setHoveredBtn("group")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onGroup}
            title="Group"
          >
            <Icons.group />
          </button>
          <button
            style={btnStyle("ungroup")}
            onMouseEnter={() => setHoveredBtn("ungroup")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onUngroup}
            title="Ungroup"
          >
            <Icons.ungroup />
          </button>

          <span style={styles.sep} />

          {/* Delete */}
          <button
            style={{
              ...btnStyle("delete"),
              color: hoveredBtn === "delete" ? "#dc2626" : "#374151",
            }}
            onMouseEnter={() => setHoveredBtn("delete")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={onDelete}
            title="Delete (Del)"
          >
            <Icons.trash />
          </button>
        </>
      )}

      {/* Spacer */}
      <div style={styles.spacer} />

      {/* Export */}
      <button
        style={btnStyle("export")}
        onMouseEnter={() => setHoveredBtn("export")}
        onMouseLeave={() => setHoveredBtn(null)}
        onClick={onExportSVG}
        title="Export to SVG"
      >
        <Icons.download />
        <span style={{ marginLeft: "4px", fontSize: "12px" }}>Export</span>
      </button>
    </div>
  );
}
