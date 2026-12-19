import React, { useLayoutEffect, useRef, useState } from "react";
import {
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Pencil,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
  Upload,
  UserMinus,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { canShare, downloadFiles, useDrawersUi } from "./drawersActions";
import { OpenWithButton } from "./OpenWithButton";
import { opensInApp } from "./drawersUtils";
import {
  canSyncHere,
  drawersSync,
  keepCopy,
  syncToVault,
} from "./drawersVaultSync";

interface DrawersContextMenuProps {
  x: number;
  y: number;
  fileId: string | null;
  onClose: () => void;
}

export function DrawersContextMenu({
  x,
  y,
  fileId,
  onClose,
}: DrawersContextMenuProps) {
  const ui = useDrawersUi();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Keep the menu on screen near the right / bottom edges
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
    el.querySelector<HTMLButtonElement>("button")?.focus();
  }, [x, y]);

  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  const file = fileId ? drawersStore.getFile(fileId) : null;
  const selection = drawersStore.getSelectedItems();
  const targets =
    file && selection.some((f) => f.id === file.id)
      ? selection
      : file
        ? [file]
        : [];
  const multiple = targets.length > 1;
  const syncable = !!file && canSyncHere();
  const allLinked =
    syncable &&
    targets.every((f) => f.type === "file" && drawersSync.isLinked(f.id));
  const anyLinked = syncable && targets.some((f) => drawersSync.isLinked(f.id));
  const syncState =
    syncable && !multiple && file ? drawersSync.getState(file.id) : null;

  return (
    <div
      ref={ref}
      className="dr-context-menu"
      role="menu"
      style={pos}
      onKeyDown={onKeyDown}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!file ? (
        <>
          <button
            role="menuitem"
            onClick={run(() => drawersStore.createFolder())}
          >
            <FolderPlus size={16} aria-hidden />
            New folder
          </button>
          <button role="menuitem" onClick={run(ui.pickUpload)}>
            <Upload size={16} aria-hidden />
            Upload files
          </button>
          <button role="menuitem" onClick={run(ui.pickFolderUpload)}>
            <FolderUp size={16} aria-hidden />
            Upload folder
          </button>
        </>
      ) : drawersStore.isSharedView() ? (
        <>
          {!multiple && (
            <button role="menuitem" onClick={run(() => ui.previewFile(file))}>
              <Eye size={16} aria-hidden />
              Preview
              <kbd>Enter</kbd>
            </button>
          )}
          <button role="menuitem" onClick={run(() => downloadFiles(targets))}>
            <Download size={16} aria-hidden />
            {`Download${multiple ? ` ${targets.length} items` : ""}`}
          </button>
          <button
            role="menuitem"
            onClick={run(() => {
              for (const f of targets) void drawersStore.saveSharedCopy(f.id);
            })}
          >
            <Copy size={16} aria-hidden />
            Save a copy to My Drawers
          </button>
          {!multiple && (
            <>
              <div className="dr-dropdown-divider" />
              <button
                role="menuitem"
                className="danger"
                onClick={run(() => void drawersStore.leaveShared(file.id))}
              >
                <UserMinus size={16} aria-hidden />
                Remove from Shared with me
              </button>
            </>
          )}
        </>
      ) : drawersStore.isTrashView() ? (
        <>
          {!multiple && file.type === "file" && (
            <button role="menuitem" onClick={run(() => ui.previewFile(file))}>
              <Eye size={16} aria-hidden />
              Preview
            </button>
          )}
          <button
            role="menuitem"
            onClick={run(() =>
              drawersStore.restoreFiles(targets.map((f) => f.id)),
            )}
          >
            <RotateCcw size={16} aria-hidden />
            Restore{multiple ? ` ${targets.length} items` : ""}
          </button>
          <div className="dr-dropdown-divider" />
          <button
            role="menuitem"
            className="danger"
            onClick={run(() => ui.requestDelete(targets.map((f) => f.id)))}
          >
            <Trash2 size={16} aria-hidden />
            Delete forever
            <kbd>Del</kbd>
          </button>
        </>
      ) : (
        <>
          {!multiple && (
            <button
              role="menuitem"
              onClick={run(() =>
                file.type === "folder"
                  ? ui.openFile(file)
                  : ui.previewFile(file),
              )}
            >
              {file.type === "folder" ? (
                <FolderOpen size={16} aria-hidden />
              ) : (
                <Eye size={16} aria-hidden />
              )}
              {file.type === "folder" ? "Open" : "Preview"}
              {!opensInApp(file) && <kbd>Enter</kbd>}
            </button>
          )}
          {!multiple && (
            <OpenWithButton
              role="menuitem"
              file={file}
              onBeforeOpen={onClose}
              shortcut={opensInApp(file) ? "Enter" : undefined}
            />
          )}
          {!multiple && canShare(file) && (
            <button role="menuitem" onClick={run(() => ui.shareFile(file))}>
              <Share2 size={16} aria-hidden />
              Share…
            </button>
          )}
          <button role="menuitem" onClick={run(() => downloadFiles(targets))}>
            <Download size={16} aria-hidden />
            {targets.some((f) => f.type === "folder")
              ? "Download as .zip"
              : `Download${multiple ? ` ${targets.length} items` : ""}`}
          </button>
          {syncable && (
            <>
              <div className="dr-dropdown-divider" />
              {syncState === "conflict" ? (
                <>
                  <button
                    role="menuitem"
                    onClick={run(() => void keepCopy(file, "local"))}
                  >
                    <CloudUpload size={16} aria-hidden />
                    Keep this browser's copy
                  </button>
                  <button
                    role="menuitem"
                    onClick={run(() => void keepCopy(file, "vault"))}
                  >
                    <Download size={16} aria-hidden />
                    Keep the vault's copy
                  </button>
                </>
              ) : (
                <button
                  role="menuitem"
                  onClick={run(
                    () =>
                      void syncToVault(
                        targets.map((f) => f.id),
                        ui.openVault,
                      ),
                  )}
                >
                  {allLinked ? (
                    <RefreshCw size={16} aria-hidden />
                  ) : (
                    <CloudUpload size={16} aria-hidden />
                  )}
                  {allLinked ? "Sync now" : "Sync to vault"}
                </button>
              )}
              {anyLinked && (
                <button
                  role="menuitem"
                  onClick={run(() =>
                    drawersSync.unlink(targets.map((f) => f.id)),
                  )}
                >
                  <CloudOff size={16} aria-hidden />
                  Stop syncing
                </button>
              )}
            </>
          )}
          <div className="dr-dropdown-divider" />
          {!multiple && (
            <button
              role="menuitem"
              onClick={run(() => drawersStore.startRename(file.id))}
            >
              <Pencil size={16} aria-hidden />
              Rename
              <kbd>F2</kbd>
            </button>
          )}
          {!multiple && (
            <button
              role="menuitem"
              onClick={run(() => void drawersStore.duplicateFile(file.id))}
            >
              <Copy size={16} aria-hidden />
              Make a copy
            </button>
          )}
          <button
            role="menuitem"
            onClick={run(() => ui.requestMove(targets.map((f) => f.id)))}
          >
            <FolderInput size={16} aria-hidden />
            Move to…
          </button>
          <div className="dr-dropdown-divider" />
          <button
            role="menuitem"
            className="danger"
            onClick={run(() => ui.requestDelete(targets.map((f) => f.id)))}
          >
            <Trash2 size={16} aria-hidden />
            Move to Trash
            <kbd>Del</kbd>
          </button>
        </>
      )}
    </div>
  );
}
