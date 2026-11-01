import React from "react";
import { Layout, Users, Layers, ZoomIn } from "lucide-react";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { InstallButton } from "@desk/platform/pwa/PwaControls";

interface BoardsStatusBarProps {
  zoom: number;
  elementCount: number;
  selectedCount: number;
  boardName: string;
  connectedUsers?: number;
}

const styles = {
  statusBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "4px 12px",
    background: "var(--toolbar-bg)",
    borderTop: "1px solid var(--toolbar-border)",
    fontSize: "11px",
    color: "var(--text-secondary)",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    flexShrink: 0,
    minHeight: "28px",
  } as React.CSSProperties,
  left: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
  } as React.CSSProperties,
  right: {
    display: "flex",
    alignItems: "center",
    gap: "16px",
  } as React.CSSProperties,
  item: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
  } as React.CSSProperties,
  separator: {
    color: "var(--border-primary)",
  } as React.CSSProperties,
  boardName: {
    fontWeight: 500,
    color: "var(--text-primary)",
  } as React.CSSProperties,
  online: {
    color: "var(--success)",
  } as React.CSSProperties,
  icon: {
    width: "12px",
    height: "12px",
    flexShrink: 0,
  } as React.CSSProperties,
};

export function BoardsStatusBar({
  zoom,
  elementCount,
  selectedCount,
  boardName,
  connectedUsers = 1,
}: BoardsStatusBarProps) {
  return (
    <div style={styles.statusBar}>
      <div style={styles.left}>
        <div style={styles.item}>
          <Layout style={styles.icon} />
          <span style={styles.boardName}>{boardName}</span>
        </div>
        <span style={styles.separator}>|</span>
        <div style={styles.item}>
          <Layers style={styles.icon} />
          <span>
            {elementCount} element{elementCount !== 1 ? "s" : ""}
            {selectedCount > 0 && ` (${selectedCount} selected)`}
          </span>
        </div>
      </div>
      <div style={styles.right}>
        {connectedUsers > 1 && (
          <>
            <div style={{ ...styles.item, ...styles.online }}>
              <Users style={styles.icon} />
              <span>{connectedUsers} online</span>
            </div>
            <span style={styles.separator}>|</span>
          </>
        )}
        <div style={styles.item}>
          <ZoomIn style={styles.icon} />
          <span>{Math.round(zoom * 100)}%</span>
        </div>
        <span style={styles.separator}>|</span>
        <InstallButton appId="boards" />
        <ProductSwitcher currentProduct="boards" />
      </div>
    </div>
  );
}
