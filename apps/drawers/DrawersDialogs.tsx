import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Folder, HardDrive, X } from "lucide-react";
import { drawersStore } from "./drawersStore";
import { formatSize, isInside } from "./drawersUtils";
import type { DriveFile } from "./types";

function Dialog({
  title,
  onClose,
  children,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => previous?.focus?.();
  }, []);
  return (
    <div className="dr-overlay" onMouseDown={onClose}>
      <div
        ref={ref}
        className={`dr-dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="dr-dialog-header">
          <h2>{title}</h2>
          <button className="dr-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDeleteDialog({
  ids,
  onClose,
}: {
  ids: string[];
  onClose: () => void;
}) {
  const items = ids
    .map((id) => drawersStore.getFile(id))
    .filter((f): f is DriveFile => !!f);
  const nested = items
    .filter((f) => f.type === "folder")
    .reduce(
      (acc, f) => {
        const summary = drawersStore.getFolderSummary(f.id);
        return {
          items: acc.items + summary.items,
          size: acc.size + summary.size,
        };
      },
      { items: 0, size: 0 },
    );
  const emptying =
    items.length > 0 && items.length === drawersStore.getTrashedFiles().length;
  const title = emptying
    ? "Empty the Trash?"
    : items.length === 1
      ? `Delete “${items[0].name}” forever?`
      : `Delete ${items.length} items forever?`;

  return (
    <Dialog title={title} onClose={onClose}>
      <p className="dr-dialog-body">
        {nested.items > 0
          ? `This also deletes everything inside (${formatSize(nested.size)}). `
          : ""}
        {drawersStore.getStorageKind() === "zk"
          ? "They're removed from your vault on every device and can't be recovered."
          : "They're removed from this browser and can't be recovered."}
      </p>
      <div className="dr-dialog-actions">
        <button className="dr-ghost-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="dr-danger-btn"
          data-autofocus
          onClick={() => {
            drawersStore.deleteFiles(ids);
            drawersStore.showNotice(
              "success",
              emptying
                ? "Emptied the Trash"
                : items.length === 1
                  ? `Deleted “${items[0].name}” forever`
                  : `Deleted ${items.length} items forever`,
            );
            onClose();
          }}
        >
          {emptying ? "Empty Trash" : "Delete forever"}
        </button>
      </div>
    </Dialog>
  );
}

function MoveTreeNode({
  folder,
  level,
  movingIds,
  target,
  onPick,
}: {
  folder: DriveFile;
  level: number;
  movingIds: string[];
  target: string | null;
  onPick: (id: string) => void;
}) {
  const all = drawersStore.getAllFiles();
  const [open, setOpen] = useState(() =>
    isInside(all, drawersStore.getCurrentFolderId(), folder.id),
  );
  const children = drawersStore.getChildFolders(folder.id);
  // A folder can't go inside itself
  const blocked = movingIds.includes(folder.id);
  return (
    <li>
      <div
        className={`dr-move-row ${target === folder.id ? "active" : ""}`}
        style={{ paddingLeft: 8 + level * 16 }}
      >
        {children.length > 0 && !blocked ? (
          <button
            className={`dr-tree-toggle ${open ? "open" : ""}`}
            onClick={() => setOpen(!open)}
            aria-label="Toggle"
          >
            <ChevronRight size={14} />
          </button>
        ) : (
          <span className="dr-tree-toggle-spacer" />
        )}
        <button
          className="dr-tree-label"
          disabled={blocked}
          onClick={() => onPick(folder.id)}
        >
          <Folder
            size={16}
            className="dr-icon dr-icon-folder"
            fill="currentColor"
            fillOpacity={0.2}
            aria-hidden
          />
          <span>{folder.name}</span>
        </button>
      </div>
      {open && !blocked && children.length > 0 && (
        <ul>
          {children.map((child) => (
            <MoveTreeNode
              key={child.id}
              folder={child}
              level={level + 1}
              movingIds={movingIds}
              target={target}
              onPick={onPick}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function MoveDialog({
  ids,
  onClose,
}: {
  ids: string[];
  onClose: () => void;
}) {
  const [target, setTarget] = useState<string | null>(
    drawersStore.getCurrentFolderId(),
  );
  const items = ids
    .map((id) => drawersStore.getFile(id))
    .filter((f): f is DriveFile => !!f);
  const canMove = drawersStore.canMoveInto(ids, target);
  const targetName = target ? drawersStore.getFile(target)?.name : "My Drawers";
  const title =
    items.length === 1
      ? `Move “${items[0].name}”`
      : `Move ${items.length} items`;

  return (
    <Dialog title={title} onClose={onClose} className="dr-move-dialog">
      <ul className="dr-move-tree" role="tree">
        <li>
          <div className={`dr-move-row ${target === null ? "active" : ""}`}>
            <button className="dr-tree-label" onClick={() => setTarget(null)}>
              <HardDrive size={16} aria-hidden />
              <span>My Drawers</span>
            </button>
          </div>
          <ul>
            {drawersStore.getChildFolders(null).map((folder) => (
              <MoveTreeNode
                key={folder.id}
                folder={folder}
                level={1}
                movingIds={ids}
                target={target}
                onPick={setTarget}
              />
            ))}
          </ul>
        </li>
      </ul>
      <div className="dr-dialog-actions">
        <button className="dr-ghost-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="dr-primary-btn"
          data-autofocus
          disabled={!canMove}
          onClick={() => {
            drawersStore.moveFiles(ids, target);
            onClose();
          }}
        >
          Move to {targetName}
        </button>
      </div>
    </Dialog>
  );
}
