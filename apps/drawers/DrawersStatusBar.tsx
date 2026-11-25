import React, { useEffect } from "react";
import { CheckCircle, XCircle, X } from "lucide-react";
import { drawersStore } from "./drawersStore";
import { useDrawers } from "./useDrawers";
import { formatSize } from "./drawersUtils";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import type { DrawersNotice } from "./types";

export function DrawersStatusBar() {
  useDrawers();
  const visible = drawersStore.getVisibleFiles();
  const selected = drawersStore.getSelectedItems();
  const selectedSize = selected.reduce((sum, f) => sum + (f.size || 0), 0);

  return (
    <footer className="dr-statusbar">
      <span aria-live="polite">
        {selected.length > 0
          ? `${selected.length} of ${visible.length} selected${selectedSize ? ` · ${formatSize(selectedSize)}` : ""}`
          : `${visible.length} ${visible.length === 1 ? "item" : "items"}`}
      </span>
      <span className="dr-statusbar-hint dr-hide-mobile">
        {drawersStore.isOffline()
          ? "Offline · changes paused"
          : drawersStore.getStorageKind() === "zk"
            ? "End-to-end encrypted in your vault"
            : "Saved on this device"}
      </span>
      <InstallButton appId="drawers" />
      <ProductSwitcher currentProduct="drawers" />
    </footer>
  );
}

function Toast({ id, type, message, action }: DrawersNotice) {
  useEffect(() => {
    const timer = setTimeout(
      () => drawersStore.dismissNotice(id),
      type === "error" || action ? 6000 : 3500,
    );
    return () => clearTimeout(timer);
  }, [id, type, action]);
  return (
    <div
      className={`dr-toast ${type}`}
      role={type === "error" ? "alert" : "status"}
    >
      {type === "success" ? (
        <CheckCircle size={16} aria-hidden />
      ) : (
        <XCircle size={16} aria-hidden />
      )}
      <span>{message}</span>
      {action && (
        <button
          className="dr-toast-action"
          onClick={() => {
            drawersStore.dismissNotice(id);
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
      <button
        className="dr-icon-btn"
        onClick={() => drawersStore.dismissNotice(id)}
        aria-label="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function DrawersToasts() {
  useDrawers();
  const notices = drawersStore.getNotices();
  return (
    <div className="dr-toasts">
      {notices.map((n) => (
        <Toast key={n.id} {...n} />
      ))}
    </div>
  );
}
