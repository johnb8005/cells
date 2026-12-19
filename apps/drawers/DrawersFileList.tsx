import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CloudUpload,
  Download,
  FolderInput,
  FolderPlus,
  HardDrive,
  Copy,
  Loader2,
  Lock,
  MoreVertical,
  RotateCcw,
  ScanLine,
  RotateCw,
  WifiOff,
  SearchX,
  Trash2,
  Upload,
  X,
  Users,
} from "lucide-react";
import { drawersStore, TRASH_DAYS } from "./drawersStore";
import { useDrawers } from "./useDrawers";
import { DRAG_MIME, downloadFiles, useDrawersUi } from "./drawersActions";
import { useFolderDrop } from "./DrawersSidebar";
import { switchToLocal } from "./drawersBackend";
import { VaultConnectScreen } from "@desk/zk/ui/VaultConnect";
import { FileIcon, FileThumbnail } from "./fileIcons";
import { SyncBadge } from "./SyncBadge";
import { canSyncHere, syncToVault } from "./drawersVaultSync";
import { formatDate, formatSize, getExtension } from "./drawersUtils";
import type { BreadcrumbItem, DriveFile, SortBy, ViewMode } from "./types";

const pluralize = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

const coarsePointer = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(pointer: coarse)").matches;

function RenameInput({ file }: { file: DriveFile }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(file.name);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus();
    // Select the name without the extension, like Finder / Explorer
    const ext = file.type === "file" ? getExtension(file.name) : "";
    input.setSelectionRange(
      0,
      ext ? file.name.length - ext.length - 1 : file.name.length,
    );
  }, []);

  const commit = () => {
    if (done.current) return;
    const result = drawersStore.renameFile(file.id, value);
    if (result) {
      setError(result);
      ref.current?.focus();
    } else {
      done.current = true;
    }
  };

  return (
    <span className="dr-rename">
      <input
        ref={ref}
        value={value}
        aria-label={`Rename ${file.name}`}
        aria-invalid={!!error}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            done.current = true;
            drawersStore.startRename(null);
          }
        }}
        onBlur={() => {
          if (done.current) return;
          // Leaving with an invalid name keeps the old one rather than trapping focus
          if (drawersStore.renameFile(file.id, value))
            drawersStore.startRename(null);
          done.current = true;
        }}
      />
      {error && (
        <span className="dr-rename-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

interface FileItemProps {
  file: DriveFile;
  viewMode: ViewMode;
  isSelected: boolean;
  isRenaming: boolean;
  showLocation: boolean;
}

function FileItem({
  file,
  viewMode,
  isSelected,
  isRenaming,
  showLocation,
}: FileItemProps) {
  const ui = useDrawersUi();
  const inTrash = drawersStore.isTrashView();
  const readOnly = inTrash || drawersStore.isSharedView();
  const drop = useFolderDrop(file.type === "folder" ? file.id : null);
  const dropProps = file.type === "folder" && !readOnly ? drop.props : {};
  const location = file.sharedBy
    ? `From ${file.sharedBy}`
    : drawersStore.getLocation(file) || "My Drawers";

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (e.shiftKey) drawersStore.select(file.id, "range");
    else if (e.metaKey || e.ctrlKey) drawersStore.select(file.id, "toggle");
    else if (coarsePointer() && drawersStore.getSelectedFiles().size === 0)
      ui.openFile(file);
    else drawersStore.select(file.id);
  };

  const handleDragStart = (e: React.DragEvent) => {
    if (!drawersStore.getSelectedFiles().has(file.id))
      drawersStore.select(file.id);
    const ids = Array.from(drawersStore.getSelectedFiles());
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids));
    e.dataTransfer.setData(
      "text/plain",
      drawersStore
        .getSelectedItems()
        .map((f) => f.name)
        .join("\n"),
    );
    e.dataTransfer.effectAllowed = "move";
  };

  const common = {
    role: "option",
    "aria-selected": isSelected,
    tabIndex: 0,
    draggable: !isRenaming && !readOnly,
    "data-file-id": file.id,
    onClick: handleClick,
    onDoubleClick: () => !isRenaming && ui.openFile(file),
    onContextMenu: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!drawersStore.getSelectedFiles().has(file.id))
        drawersStore.select(file.id);
      ui.openContextMenu(e, file.id);
    },
    onDragStart: handleDragStart,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (isRenaming || e.target !== e.currentTarget) return;
      if (e.key === "Enter") {
        e.stopPropagation();
        ui.openFile(file);
      } else if (e.key === " ") {
        e.preventDefault();
        drawersStore.select(
          file.id,
          e.metaKey || e.ctrlKey ? "toggle" : "replace",
        );
      }
    },
    ...dropProps,
  };

  const name = isRenaming ? (
    <RenameInput file={file} />
  ) : (
    <span className="dr-file-name" title={file.name}>
      {file.name}
    </span>
  );

  const moreButton = (
    <button
      className="dr-more-btn"
      aria-label={`More actions for ${file.name}`}
      onClick={(e) => {
        e.stopPropagation();
        if (!drawersStore.getSelectedFiles().has(file.id))
          drawersStore.select(file.id);
        ui.openContextMenu(e, file.id);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <MoreVertical size={16} />
    </button>
  );

  const classes = `${isSelected ? "selected" : ""} ${drop.over ? "drop-over" : ""}`;

  if (viewMode === "grid") {
    return (
      <div
        className={`dr-tile ${file.type === "folder" ? "dr-tile-folder" : ""} ${classes}`}
        {...common}
      >
        {file.type === "folder" ? (
          <div className="dr-tile-folder-row">
            <FileIcon file={file} size={20} />
            {name}
            {moreButton}
          </div>
        ) : (
          <>
            <div className="dr-tile-thumb">
              <FileThumbnail file={file} />
            </div>
            <div className="dr-tile-footer">
              <FileIcon file={file} size={16} />
              {name}
              <SyncBadge file={file} />
              {moreButton}
            </div>
          </>
        )}
        {showLocation && <div className="dr-tile-location">{location}</div>}
      </div>
    );
  }

  return (
    <div className={`dr-row ${classes}`} {...common}>
      <span className="dr-col-name">
        <FileIcon file={file} size={20} />
        {name}
        <SyncBadge file={file} />
      </span>
      {showLocation && <span className="dr-col-location">{location}</span>}
      <span className="dr-col-date">
        {formatDate(
          inTrash ? (file.trashedAt ?? file.updatedAt) : file.updatedAt,
        )}
      </span>
      <span className="dr-col-size">
        {file.type === "folder"
          ? pluralize(drawersStore.getFolderSummary(file.id).items, "item")
          : formatSize(file.size)}
      </span>
      {moreButton}
    </div>
  );
}

function Breadcrumb({
  item,
  isLast,
}: {
  item: BreadcrumbItem;
  isLast: boolean;
}) {
  const drop = useFolderDrop(item.id);
  return (
    <li>
      <button
        className={`dr-crumb ${isLast ? "current" : ""} ${drop.over ? "drop-over" : ""}`}
        aria-current={isLast ? "page" : undefined}
        onClick={() => drawersStore.setCurrentFolder(item.id)}
        {...drop.props}
      >
        {item.name}
      </button>
    </li>
  );
}

function SortHeader({
  id,
  label,
  className,
}: {
  id: SortBy;
  label: string;
  className: string;
}) {
  const active = drawersStore.getSortBy() === id;
  const Icon = drawersStore.getSortOrder() === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      className={`${className} dr-sort-header ${active ? "active" : ""}`}
      onClick={() => drawersStore.setSort(id)}
      aria-sort={
        active
          ? drawersStore.getSortOrder() === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      {label}
      {active && <Icon size={12} aria-hidden />}
    </button>
  );
}

function SelectionBar() {
  const ui = useDrawersUi();
  const items = drawersStore.getSelectedItems();
  if (items.length === 0) return null;
  const ids = items.map((f) => f.id);
  if (drawersStore.isSharedView()) {
    return (
      <div
        className="dr-selection-bar"
        role="toolbar"
        aria-label="Selection actions"
      >
        <button
          className="dr-icon-btn"
          onClick={() => drawersStore.clearSelection()}
          aria-label="Clear selection"
        >
          <X size={16} />
        </button>
        <span className="dr-selection-count">{items.length} selected</span>
        <button className="dr-ghost-btn" onClick={() => downloadFiles(items)}>
          <Download size={16} aria-hidden />
          <span className="dr-hide-mobile">Download</span>
        </button>
        <button
          className="dr-ghost-btn"
          onClick={() => {
            for (const id of ids) void drawersStore.saveSharedCopy(id);
          }}
        >
          <Copy size={16} aria-hidden />
          <span className="dr-hide-mobile">Save a copy</span>
        </button>
      </div>
    );
  }
  if (drawersStore.isTrashView()) {
    return (
      <div
        className="dr-selection-bar"
        role="toolbar"
        aria-label="Selection actions"
      >
        <button
          className="dr-icon-btn"
          onClick={() => drawersStore.clearSelection()}
          aria-label="Clear selection"
        >
          <X size={16} />
        </button>
        <span className="dr-selection-count">{items.length} selected</span>
        <button
          className="dr-ghost-btn"
          onClick={() => drawersStore.restoreFiles(ids)}
        >
          <RotateCcw size={16} aria-hidden />
          <span className="dr-hide-mobile">Restore</span>
        </button>
        <button
          className="dr-ghost-btn danger"
          onClick={() => ui.requestDelete(ids)}
        >
          <Trash2 size={16} aria-hidden />
          <span className="dr-hide-mobile">Delete forever</span>
        </button>
      </div>
    );
  }
  return (
    <div
      className="dr-selection-bar"
      role="toolbar"
      aria-label="Selection actions"
    >
      <button
        className="dr-icon-btn"
        onClick={() => drawersStore.clearSelection()}
        aria-label="Clear selection"
      >
        <X size={16} />
      </button>
      <span className="dr-selection-count">{items.length} selected</span>
      <button className="dr-ghost-btn" onClick={() => downloadFiles(items)}>
        <Download size={16} aria-hidden />
        <span className="dr-hide-mobile">Download</span>
      </button>
      <button className="dr-ghost-btn" onClick={() => ui.requestMove(ids)}>
        <FolderInput size={16} aria-hidden />
        <span className="dr-hide-mobile">Move</span>
      </button>
      {canSyncHere() && (
        <button
          className="dr-ghost-btn"
          onClick={() => void syncToVault(ids, ui.openVault)}
        >
          <CloudUpload size={16} aria-hidden />
          <span className="dr-hide-mobile">Sync to vault</span>
        </button>
      )}
      <button
        className="dr-ghost-btn danger"
        onClick={() => ui.requestDelete(ids)}
      >
        <Trash2 size={16} aria-hidden />
        <span className="dr-hide-mobile">Delete</span>
      </button>
    </div>
  );
}

export function DrawersFileList() {
  useDrawers();
  const ui = useDrawersUi();
  const files = drawersStore.getVisibleFiles();
  const viewMode = drawersStore.getViewMode();
  const selected = drawersStore.getSelectedFiles();
  const renamingId = drawersStore.getRenamingId();
  const searching = drawersStore.isSearching();
  const breadcrumbs = drawersStore.getBreadcrumbs();
  const folders = files.filter((f) => f.type === "folder");
  const plainFiles = files.filter((f) => f.type === "file");
  const status = drawersStore.getStatus();
  const offline = drawersStore.isOffline();
  const inTrash = drawersStore.isTrashView();
  const inShared = drawersStore.isSharedView();
  const showLocation = searching || inTrash || inShared;

  const renderItems = (items: DriveFile[]) =>
    items.map((file) => (
      <FileItem
        key={file.id}
        file={file}
        viewMode={viewMode}
        isSelected={selected.has(file.id)}
        isRenaming={renamingId === file.id}
        showLocation={showLocation}
      />
    ));

  return (
    <main
      className="dr-content"
      onClick={() => drawersStore.clearSelection()}
      onContextMenu={(e) => {
        if (searching || inTrash || inShared) return;
        drawersStore.clearSelection();
        ui.openContextMenu(e, null);
      }}
    >
      <div className="dr-content-header">
        {inTrash && !searching ? (
          <h1 className="dr-search-title">Trash</h1>
        ) : inShared && !searching ? (
          <h1 className="dr-search-title">Shared with me</h1>
        ) : searching ? (
          <h1 className="dr-search-title">
            {files.length} {files.length === 1 ? "result" : "results"} for “
            {drawersStore.getSearchQuery().trim()}”
          </h1>
        ) : (
          <nav aria-label="Folder path">
            <ol className="dr-crumbs">
              {breadcrumbs.map((item, index) => (
                <React.Fragment key={item.id ?? "root"}>
                  {index > 0 && (
                    <ChevronRight
                      size={14}
                      className="dr-crumb-sep"
                      aria-hidden
                    />
                  )}
                  <Breadcrumb
                    item={item}
                    isLast={index === breadcrumbs.length - 1}
                  />
                </React.Fragment>
              ))}
            </ol>
          </nav>
        )}
        <SelectionBar />
      </div>

      {offline && status === "ready" && (
        <div className="dr-offline" role="status">
          <WifiOff size={16} aria-hidden />
          <span>
            <strong>You're offline.</strong> Showing your vault as last synced
            on this device. Files you've opened here before still open; changes
            are paused until you're back online.
          </span>
        </div>
      )}
      {inTrash &&
        status === "ready" &&
        drawersStore.getTrashedFiles().length > 0 && (
          <div className="dr-trash-note">
            <span>
              Items in the Trash are deleted for good after {TRASH_DAYS} days.
            </span>
            <button
              className="dr-ghost-btn danger"
              onClick={(e) => {
                e.stopPropagation();
                ui.requestDelete(
                  drawersStore.getTrashedFiles().map((f) => f.id),
                );
              }}
            >
              Empty Trash
            </button>
          </div>
        )}
      {status !== "ready" ? (
        <StorageState status={status} />
      ) : inShared &&
        files.length === 0 &&
        drawersStore.getSharedStatus() === "loading" ? (
        <div className="dr-empty" role="status">
          <Loader2
            size={36}
            strokeWidth={1.5}
            className="dr-spin"
            aria-hidden
          />
          <p>Looking for files shared with you…</p>
        </div>
      ) : files.length === 0 && inShared && !searching ? (
        <div className="dr-empty">
          <Users size={40} strokeWidth={1.5} aria-hidden />
          <p>Nothing shared with you yet</p>
          <span>
            When someone sends you a Desk link to a file and you open it, the
            file shows up here, still end-to-end encrypted.
          </span>
        </div>
      ) : files.length === 0 && inTrash && !searching ? (
        <div className="dr-empty">
          <Trash2 size={40} strokeWidth={1.5} aria-hidden />
          <p>The Trash is empty</p>
          <span>
            Deleted files and folders wait here for {TRASH_DAYS} days, so you
            can put them back.
          </span>
        </div>
      ) : files.length === 0 ? (
        searching ? (
          <div className="dr-empty">
            <SearchX size={40} strokeWidth={1.5} aria-hidden />
            <p>No files match “{drawersStore.getSearchQuery().trim()}”</p>
            <span>
              Search looks at file and folder names in all your drawers.
            </span>
            <button
              className="dr-ghost-btn"
              onClick={() => drawersStore.setSearchQuery("")}
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="dr-empty">
            <Upload size={40} strokeWidth={1.5} aria-hidden />
            <p>
              {drawersStore.getCurrentFolder()
                ? "This folder is empty"
                : "Nothing in your drawers yet"}
            </p>
            <span>Drag files here from your computer, or:</span>
            <div className="dr-empty-actions">
              <button
                className="dr-primary-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  ui.pickUpload();
                }}
              >
                <Upload size={16} aria-hidden />
                Upload files
              </button>
              <button
                className="dr-ghost-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  drawersStore.createFolder();
                }}
              >
                <FolderPlus size={16} aria-hidden />
                New folder
              </button>
              <button
                className="dr-ghost-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  ui.openScanner();
                }}
              >
                <ScanLine size={16} aria-hidden />
                Scan document
              </button>
            </div>
          </div>
        )
      ) : viewMode === "grid" ? (
        <div
          className="dr-scroll"
          role="listbox"
          aria-multiselectable
          aria-label="Files"
        >
          {folders.length > 0 && (
            <section>
              <h2 className="dr-section-title">Folders</h2>
              <div className="dr-grid dr-grid-folders">
                {renderItems(folders)}
              </div>
            </section>
          )}
          {plainFiles.length > 0 && (
            <section>
              <h2 className="dr-section-title">Files</h2>
              <div className="dr-grid">{renderItems(plainFiles)}</div>
            </section>
          )}
        </div>
      ) : (
        <div
          className={`dr-scroll dr-list ${showLocation ? "with-location" : ""}`}
        >
          <div
            className="dr-row dr-list-header"
            onClick={(e) => e.stopPropagation()}
          >
            <SortHeader id="name" label="Name" className="dr-col-name" />
            {showLocation && (
              <span className="dr-col-location">
                {inTrash ? "Was in" : inShared ? "Shared by" : "Location"}
              </span>
            )}
            <SortHeader
              id="date"
              label={inTrash ? "Deleted" : inShared ? "Added" : "Modified"}
              className="dr-col-date"
            />
            <SortHeader id="size" label="Size" className="dr-col-size" />
            <span className="dr-more-spacer" />
          </div>
          <div role="listbox" aria-multiselectable aria-label="Files">
            {renderItems(files)}
          </div>
        </div>
      )}
    </main>
  );
}

/** What the main view shows while the vault is locked, loading or unreachable. */
function StorageState({ status }: { status: "loading" | "locked" | "error" }) {
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  if (status === "loading") {
    return (
      <div className="dr-empty" role="status">
        <Loader2 size={36} strokeWidth={1.5} className="dr-spin" aria-hidden />
        <p>Opening your vault…</p>
        <span>Decrypting the file list in this browser.</span>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="dr-empty" role="alert">
        <Lock size={40} strokeWidth={1.5} aria-hidden />
        <p>Couldn't open your vault</p>
        <span>{drawersStore.getLoadError()}</span>
        <div className="dr-empty-actions">
          <button
            className="dr-primary-btn"
            onClick={stop(() => void drawersStore.reload())}
          >
            <RotateCw size={16} aria-hidden />
            Try again
          </button>
          <button
            className="dr-ghost-btn"
            onClick={stop(() => switchToLocal())}
          >
            <HardDrive size={16} aria-hidden />
            Use this browser
          </button>
        </div>
      </div>
    );
  }
  // The shared connect screen; clicks stay off the file list behind it
  return (
    <div className="dr-connect" onClick={(e) => e.stopPropagation()}>
      <VaultConnectScreen
        as="div"
        appName="Drawers"
        icon={<HardDrive size={32} />}
        appId="drawers"
        description="Files in your vault are end-to-end encrypted in this browser before they're uploaded. Only your devices can read them."
        secondary={
          <button
            className="zk-btn zk-btn-ghost"
            onClick={() => switchToLocal()}
          >
            <HardDrive size={16} aria-hidden />
            Use this browser
          </button>
        }
      />
    </div>
  );
}
