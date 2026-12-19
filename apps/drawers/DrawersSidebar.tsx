import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  CloudCheck,
  CloudOff,
  Folder,
  HardDrive,
  Lock,
  ShieldCheck,
  Trash2,
  Users,
  WifiOff,
} from "lucide-react";
import { useZkState } from "@desk/zk/ui/VaultConnect";
import { switchToLocal, switchToVault } from "./drawersBackend";
import { drawersSync, useDrawersSync } from "./drawersVaultSync";
import { drawersStore } from "./drawersStore";
import { useDrawers } from "./useDrawers";
import {
  hasExternalFiles,
  readDraggedIds,
  readDroppedItems,
  DRAG_MIME,
  useDrawersUi,
} from "./drawersActions";
import { formatSize, isInside } from "./drawersUtils";
import type { DriveFile } from "./types";

/** Drop-target props for anything that represents a folder (sidebar, breadcrumbs, folder tiles). */
export function useFolderDrop(folderId: string | null) {
  const [over, setOver] = useState(false);
  const accepts = (e: React.DragEvent) =>
    hasExternalFiles(e) || Array.from(e.dataTransfer.types).includes(DRAG_MIME);
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = hasExternalFiles(e) ? "copy" : "move";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        if (!accepts(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (hasExternalFiles(e)) {
          void readDroppedItems(e.dataTransfer).then((items) =>
            drawersStore.uploadFiles(items, folderId),
          );
        } else {
          const ids = readDraggedIds(e);
          if (drawersStore.canMoveInto(ids, folderId))
            drawersStore.moveFiles(ids, folderId);
        }
      },
    },
  };
}

interface FolderTreeItemProps {
  folder: DriveFile;
  level: number;
  currentFolderId: string | null;
  onNavigate: (folderId: string | null) => void;
}

function FolderTreeItem({
  folder,
  level,
  currentFolderId,
  onNavigate,
}: FolderTreeItemProps) {
  const ui = useDrawersUi();
  const children = drawersStore.getChildFolders(folder.id);
  const containsCurrent =
    currentFolderId !== folder.id &&
    isInside(drawersStore.getAllFiles(), currentFolderId, folder.id);
  const [expanded, setExpanded] = useState(containsCurrent);
  const drop = useFolderDrop(folder.id);

  // Reveal the current folder when it's navigated to from elsewhere
  useEffect(() => {
    if (containsCurrent) setExpanded(true);
  }, [containsCurrent]);

  const isActive =
    currentFolderId === folder.id &&
    !drawersStore.isSearching() &&
    drawersStore.getView() === "files";

  return (
    <li
      role="treeitem"
      aria-expanded={children.length ? expanded : undefined}
      aria-selected={isActive}
    >
      <div
        className={`dr-tree-row ${isActive ? "active" : ""} ${drop.over ? "drop-over" : ""}`}
        style={{ paddingLeft: 8 + level * 14 }}
        {...drop.props}
        onContextMenu={(e) => ui.openContextMenu(e, folder.id)}
      >
        {children.length > 0 ? (
          <button
            className={`dr-tree-toggle ${expanded ? "open" : ""}`}
            onClick={() => setExpanded(!expanded)}
            aria-label={
              expanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`
            }
          >
            <ChevronRight size={14} />
          </button>
        ) : (
          <span className="dr-tree-toggle-spacer" />
        )}
        <button
          className="dr-tree-label"
          onClick={() => onNavigate(folder.id)}
          title={folder.name}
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
      {expanded && children.length > 0 && (
        <ul role="group">
          {children.map((child) => (
            <FolderTreeItem
              key={child.id}
              folder={child}
              level={level + 1}
              currentFolderId={currentFolderId}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function DrawersSidebar({
  open,
  onNavigated,
}: {
  open: boolean;
  onNavigated: () => void;
}) {
  useDrawers();
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(
    null,
  );
  const currentFolderId = drawersStore.getCurrentFolderId();
  const stats = drawersStore.getStorageStats();
  const rootDrop = useFolderDrop(null);

  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((e) => e.quota && setQuota({ usage: e.usage || 0, quota: e.quota }))
      .catch(() => {});
  }, [stats.used]);

  const navigate = (folderId: string | null) => {
    drawersStore.setCurrentFolder(folderId);
    onNavigated();
  };

  const isRoot =
    currentFolderId === null &&
    !drawersStore.isSearching() &&
    drawersStore.getView() === "files";
  const kind = drawersStore.getStorageKind();
  const ready = drawersStore.isReady();

  return (
    <nav className={`dr-sidebar ${open ? "open" : ""}`} aria-label="Folders">
      <div className="dr-sidebar-scroll">
        <div
          className={`dr-tree-row dr-root-row ${isRoot ? "active" : ""} ${rootDrop.over ? "drop-over" : ""}`}
          {...rootDrop.props}
        >
          <button className="dr-tree-label" onClick={() => navigate(null)}>
            {kind === "zk" ? (
              <ShieldCheck size={18} aria-hidden />
            ) : (
              <HardDrive size={18} aria-hidden />
            )}
            <span>My Drawers</span>
          </button>
        </div>
        <ul className="dr-tree" role="tree" aria-label="Folder tree">
          {drawersStore.getChildFolders(null).map((folder) => (
            <FolderTreeItem
              key={folder.id}
              folder={folder}
              level={0}
              currentFolderId={currentFolderId}
              onNavigate={navigate}
            />
          ))}
        </ul>
        {drawersStore.hasShared() && <SharedRow onNavigated={onNavigated} />}
        <TrashRow onNavigated={onNavigated} />
      </div>

      <StoragePanel />
      <div className="dr-storage" hidden={!ready}>
        <div className="dr-storage-label">
          {kind === "zk" ? "Encrypted in your vault" : "Stored in this browser"}
        </div>
        <div className="dr-storage-used">{formatSize(stats.used)}</div>
        {quota && kind === "local" && (
          <div
            className="dr-storage-meter"
            role="meter"
            aria-label="Browser storage used"
            aria-valuemin={0}
            aria-valuemax={quota.quota}
            aria-valuenow={quota.usage}
          >
            <span
              style={{
                width: `${Math.max(1, Math.min(100, (quota.usage / quota.quota) * 100))}%`,
              }}
            />
          </div>
        )}
        <div className="dr-storage-counts">
          {stats.fileCount} {stats.fileCount === 1 ? "file" : "files"} ·{" "}
          {stats.folderCount} {stats.folderCount === 1 ? "folder" : "folders"}
        </div>
        {quota && kind === "local" && (
          <div className="dr-storage-counts">
            {formatSize(quota.usage)} of {formatSize(quota.quota)} browser
            storage used
          </div>
        )}
      </div>
    </nav>
  );
}

/** Files other vaults shared with this one. */
function SharedRow({ onNavigated }: { onNavigated: () => void }) {
  const active = drawersStore.isSharedView();
  return (
    <div className={`dr-tree-row dr-shared-row ${active ? "active" : ""}`}>
      <button
        className="dr-tree-label"
        onClick={() => {
          void drawersStore.openShared();
          onNavigated();
        }}
      >
        <Users size={18} aria-hidden />
        <span>Shared with me</span>
      </button>
    </div>
  );
}

/** The Trash in the sidebar. Items dragged onto it go to the Trash. */
function TrashRow({ onNavigated }: { onNavigated: () => void }) {
  const [over, setOver] = useState(false);
  const count = drawersStore.getTrashedFiles().length;
  const active = drawersStore.isTrashView();
  const isInternal = (e: React.DragEvent) =>
    Array.from(e.dataTransfer.types).includes(DRAG_MIME);
  return (
    <div
      className={`dr-tree-row dr-trash-row ${active ? "active" : ""} ${over ? "drop-over" : ""}`}
      onDragOver={(e) => {
        if (!isInternal(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!isInternal(e)) return;
        e.preventDefault();
        e.stopPropagation();
        drawersStore.trashFiles(readDraggedIds(e));
      }}
    >
      <button
        className="dr-tree-label"
        onClick={() => {
          drawersStore.openTrash();
          onNavigated();
        }}
      >
        <Trash2 size={18} aria-hidden />
        <span>Trash</span>
        {count > 0 && <span className="dr-tree-count">{count}</span>}
      </button>
    </div>
  );
}

/** Where Drawers keeps files: this browser or the encrypted ZK vault. */
function StoragePanel() {
  const ui = useDrawersUi();
  const zk = useZkState();
  useDrawersSync();
  const kind = drawersStore.getStorageKind();
  const linked = drawersSync
    .linkedIds()
    .filter((id) => drawersStore.getFile(id));
  const conflicts = linked.filter(
    (id) => drawersSync.getState(id) === "conflict",
  ).length;
  return (
    <div className="dr-backend">
      <div
        className="dr-segmented dr-backend-switch"
        role="group"
        aria-label="Storage"
      >
        <button
          className={kind === "local" ? "active" : ""}
          aria-pressed={kind === "local"}
          onClick={() => switchToLocal()}
        >
          <HardDrive size={14} aria-hidden />
          This browser
        </button>
        <button
          className={kind === "zk" ? "active" : ""}
          aria-pressed={kind === "zk"}
          onClick={() => {
            switchToVault();
            if (zk.status !== "unlocked") ui.openVault();
          }}
        >
          <ShieldCheck size={14} aria-hidden />
          Vault
        </button>
      </div>
      {kind === "local" && linked.length > 0 && (
        <button
          className={`dr-backend-status ${conflicts ? "offline" : zk.status !== "unlocked" ? "locked" : ""}`}
          title="Sync now"
          onClick={() =>
            zk.status === "unlocked"
              ? void drawersSync.syncNow()
              : ui.openVault()
          }
        >
          {conflicts ? (
            <AlertTriangle size={14} aria-hidden />
          ) : zk.status === "unlocked" ? (
            <CloudCheck size={14} aria-hidden />
          ) : (
            <CloudOff size={14} aria-hidden />
          )}
          <span>
            {linked.length} {linked.length === 1 ? "file" : "files"} synced to
            vault
            {conflicts
              ? ` · ${conflicts} to resolve`
              : zk.status !== "unlocked"
                ? " · paused"
                : ""}
          </span>
        </button>
      )}
      {kind === "zk" && (
        <button
          className={`dr-backend-status ${zk.status !== "unlocked" ? "locked" : drawersStore.isOffline() ? "offline" : ""}`}
          onClick={() => ui.openVault()}
        >
          {zk.status === "unlocked" && drawersStore.isOffline() ? (
            <>
              <WifiOff size={14} aria-hidden />
              <span>Offline · last synced copy</span>
            </>
          ) : zk.status === "unlocked" ? (
            <>
              <ShieldCheck size={14} aria-hidden />
              <span>Unlocked · {zk.server.replace(/^https?:\/\//, "")}</span>
            </>
          ) : (
            <>
              <Lock size={14} aria-hidden />
              <span>
                {zk.status === "busy"
                  ? "Connecting…"
                  : "Not connected · Connect vault"}
              </span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
