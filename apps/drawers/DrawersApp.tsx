import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Upload } from "lucide-react";
import { DrawersToolbar } from "./DrawersToolbar";
import { DrawersSidebar } from "./DrawersSidebar";
import { DrawersFileList } from "./DrawersFileList";
import { DrawersContextMenu } from "./DrawersContextMenu";
import { ConfirmDeleteDialog, MoveDialog } from "./DrawersDialogs";
import { DrawersPreview } from "./DrawersPreview";
import { ScanDialog } from "./scan/ScanDialog";
import { DrawersStatusBar, DrawersToasts } from "./DrawersStatusBar";
import { drawersStore } from "./drawersStore";
import {
  DrawersUiContext,
  downloadFiles,
  hasExternalFiles,
  openWith,
  pickedFolderItems,
  readDroppedItems,
  type DrawersUi,
} from "./drawersActions";
import { opensInApp } from "./drawersUtils";
import type { DriveFile } from "./types";
import { startDrawersBackend } from "./drawersBackend";
import { startDrawersSync } from "./drawersVaultSync";
import {
  openVault,
  useVaultDialogOpen,
  useZkState,
} from "@desk/zk/ui/VaultConnect";
import { ShareDialog, ShareLinkDialog } from "@desk/zk/ui/ShareDialog";
import { publicAppUrl } from "@desk/platform/shareLink";
import "./Drawers.css";

export function DrawersApp() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    fileId: string | null;
  } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<DriveFile | null>(null);
  const vaultOpen = useVaultDialogOpen();
  const vaultError = useZkState().error;

  useEffect(() => {
    startDrawersBackend();
    startDrawersSync();
  }, []);
  // A ZK Store sign-in that came back declined or failed: say why
  useEffect(() => {
    if (vaultError) openVault("Drawers");
  }, [vaultError]);
  const dragDepth = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  useFolderUrl();

  const ui: DrawersUi = useMemo(
    () => ({
      openFile(file: DriveFile) {
        if (file.type !== "folder") {
          // Markdown opens in Notes; a file in the Trash only previews
          if (
            opensInApp(file) &&
            !drawersStore.isTrashView() &&
            !drawersStore.isSharedView()
          )
            openWith(file);
          else setPreviewId(file.id);
        } else if (drawersStore.isTrashView())
          drawersStore.showNotice("error", `Restore “${file.name}” to open it`);
        else drawersStore.setCurrentFolder(file.id);
      },
      previewFile: (file: DriveFile) => setPreviewId(file.id),
      // From the Trash it's for good, so ask first; elsewhere it can be undone
      requestDelete(ids) {
        if (!ids.length) return;
        if (drawersStore.isTrashView()) setDeleteIds(ids);
        else drawersStore.trashFiles(ids);
      },
      requestMove: (ids) => ids.length && setMoveIds(ids),
      openContextMenu(e, fileId) {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, fileId });
      },
      pickUpload: () => drawersStore.isReady() && fileInputRef.current?.click(),
      pickFolderUpload: () =>
        drawersStore.isReady() && folderInputRef.current?.click(),
      openVault: () => openVault("Drawers"),
      openScanner: () => drawersStore.canEdit() && setScanOpen(true),
      shareFile(file) {
        if (drawersStore.getStorageKind() !== "zk") {
          drawersStore.showNotice(
            "error",
            `Sync “${file.name}” to your vault to share it: sharing works on vault files`,
          );
          return;
        }
        if (drawersStore.canEdit()) setShareTarget(file);
      },
    }),
    [],
  );

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const modalOpen = !!(
    previewId ||
    deleteIds ||
    moveIds ||
    vaultOpen ||
    scanOpen ||
    shareTarget
  );

  // Keyboard shortcuts for the file view
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || menu) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey;
      const selected = drawersStore.getSelectedItems();
      // Shared with me is read-only: only opening, selecting and downloading
      const shared = drawersStore.isSharedView();

      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        drawersStore.selectAll();
      } else if (e.key === "Escape") {
        if (drawersStore.isSearching()) drawersStore.setSearchQuery("");
        else drawersStore.clearSelection();
      } else if (
        (e.key === "Delete" || (e.key === "Backspace" && mod)) &&
        selected.length &&
        !shared
      ) {
        e.preventDefault();
        ui.requestDelete(selected.map((f) => f.id));
      } else if (
        e.key === "F2" &&
        selected.length === 1 &&
        !drawersStore.isTrashView() &&
        !shared
      ) {
        e.preventDefault();
        drawersStore.startRename(selected[0].id);
      } else if (e.key === "Enter" && selected.length === 1) {
        e.preventDefault();
        ui.openFile(selected[0]);
      } else if (e.key === "Backspace" && !mod && !shared) {
        const folder = drawersStore.getCurrentFolder();
        if (drawersStore.isTrashView())
          drawersStore.setCurrentFolder(drawersStore.getCurrentFolderId());
        else if (folder) drawersStore.setCurrentFolder(folder.parentId);
      } else if (e.key === "N" && e.shiftKey && !mod && !shared) {
        e.preventDefault();
        drawersStore.createFolder();
      } else if (
        e.key.toLowerCase() === "u" &&
        !mod &&
        !e.shiftKey &&
        !shared
      ) {
        e.preventDefault();
        ui.pickUpload();
      } else if (mod && e.key.toLowerCase() === "s" && selected.length) {
        e.preventDefault();
        void downloadFiles(selected);
      } else if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
        (target === document.body || target.closest(".dr-content"))
      ) {
        moveFocus(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, menu, ui]);

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) await drawersStore.uploadFiles(files);
  };

  const handleFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) await drawersStore.uploadFiles(pickedFolderItems(files));
  };

  // Drag files from the OS anywhere onto the window to upload into the current folder.
  // Folder tiles, the sidebar and breadcrumbs handle their own drops first.
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasExternalFiles(e) || drawersStore.isSharedView()) return;
      dragDepth.current++;
      setDropActive(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasExternalFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDropActive(false);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDrop: (e: React.DragEvent) => {
      dragDepth.current = 0;
      setDropActive(false);
      if (!hasExternalFiles(e) || drawersStore.isSharedView()) return;
      e.preventDefault();
      void readDroppedItems(e.dataTransfer).then((items) =>
        drawersStore.uploadFiles(items),
      );
    },
  };

  // Folder tiles stop propagation on drop, so also reset the overlay on any drop/dragend
  useEffect(() => {
    const reset = () => {
      dragDepth.current = 0;
      setDropActive(false);
    };
    window.addEventListener("drop", reset, true);
    window.addEventListener("dragend", reset, true);
    return () => {
      window.removeEventListener("drop", reset, true);
      window.removeEventListener("dragend", reset, true);
    };
  }, []);

  const currentFolderName =
    drawersStore.getCurrentFolder()?.name ?? "My Drawers";

  return (
    <DrawersUiContext.Provider value={ui}>
      <div className="drawers-app-container">
        <div className="drawers-app" {...dropHandlers}>
          <DrawersToolbar
            onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          />
          <div className="dr-body">
            <DrawersSidebar
              open={sidebarOpen}
              onNavigated={() => setSidebarOpen(false)}
            />
            {sidebarOpen && (
              <div className="dr-scrim" onClick={() => setSidebarOpen(false)} />
            )}
            <DrawersFileList />
          </div>
          <DrawersStatusBar />
          {dropActive && (
            <div className="dr-drop-overlay" aria-hidden>
              <div>
                <Upload size={32} />
                <p>Drop to upload to {currentFolderName}</p>
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={handleFileInput}
          data-testid="drawers-upload-input"
        />
        <input
          ref={folderInputRef}
          type="file"
          hidden
          onChange={handleFolderInput}
          data-testid="drawers-folder-input"
          {...({ webkitdirectory: "" } as object)}
        />
        {menu && <DrawersContextMenu {...menu} onClose={closeMenu} />}
        {deleteIds && (
          <ConfirmDeleteDialog
            ids={deleteIds}
            onClose={() => setDeleteIds(null)}
          />
        )}
        {moveIds && (
          <MoveDialog ids={moveIds} onClose={() => setMoveIds(null)} />
        )}
        {previewId && (
          <DrawersPreview
            fileId={previewId}
            onNavigate={setPreviewId}
            onClose={() => setPreviewId(null)}
          />
        )}
        {scanOpen && <ScanDialog onClose={() => setScanOpen(false)} />}
        {shareTarget && (
          <ShareDialog
            doc={shareTarget}
            appUrl={publicAppUrl("drawers")}
            // Drawers has no editor: people it's sent to view and download
            defaultRole="viewer"
            onClose={() => setShareTarget(null)}
          />
        )}
        <ShareLinkDialog
          appName="Drawers"
          noun="file"
          onOpen={(fileId) =>
            void drawersStore.openShared().then(() => {
              if (drawersStore.getFile(fileId)) setPreviewId(fileId);
            })
          }
          onOpenFolder={() => void drawersStore.openShared()}
        />
        <DrawersToasts />
      </div>
    </DrawersUiContext.Provider>
  );
}

/** Arrow keys move focus (and selection) between items, grid-aware. */
function moveFocus(e: KeyboardEvent) {
  const items = Array.from(
    document.querySelectorAll<HTMLElement>(".dr-content [data-file-id]"),
  );
  if (items.length === 0) return;
  e.preventDefault();
  const active = document.activeElement as HTMLElement | null;
  let index = items.findIndex((el) => el === active);
  if (index === -1) {
    const selected = Array.from(drawersStore.getSelectedFiles());
    index = items.findIndex(
      (el) => el.dataset.fileId === selected[selected.length - 1],
    );
  }
  let next: number;
  if (index === -1) next = 0;
  else if (e.key === "ArrowLeft") next = index - 1;
  else if (e.key === "ArrowRight") next = index + 1;
  else {
    // Find the nearest item in the row above / below by position
    const rect = items[index].getBoundingClientRect();
    const dir = e.key === "ArrowDown" ? 1 : -1;
    const candidates = items
      .map((el, i) => ({ i, r: el.getBoundingClientRect() }))
      .filter(({ r }) =>
        dir > 0 ? r.top > rect.top + 4 : r.top < rect.top - 4,
      );
    if (candidates.length === 0) return;
    const rowTop =
      dir > 0
        ? Math.min(...candidates.map((c) => c.r.top))
        : Math.max(...candidates.map((c) => c.r.top));
    const row = candidates.filter((c) => Math.abs(c.r.top - rowTop) < 4);
    next = row.reduce((best, c) =>
      Math.abs(c.r.left - rect.left) < Math.abs(best.r.left - rect.left)
        ? c
        : best,
    ).i;
  }
  next = Math.max(0, Math.min(items.length - 1, next));
  const el = items[next];
  el.focus();
  el.scrollIntoView({ block: "nearest" });
  drawersStore.select(el.dataset.fileId!, e.shiftKey ? "range" : "replace");
}

/**
 * Keep the address bar on the folder (or Trash) on screen, so Back and
 * Forward move between folders and a reload or bookmark opens the same one.
 */
function useFolderUrl() {
  useEffect(() => {
    const read = () => {
      const params = new URLSearchParams(window.location.search);
      return {
        trash: params.has("trash"),
        shared: params.has("shared"),
        folder: params.get("folder"),
      };
    };
    const urlFor = () => {
      const params = new URLSearchParams(window.location.search);
      params.delete("folder");
      params.delete("trash");
      params.delete("shared");
      const folderId = drawersStore.getCurrentFolderId();
      const own = drawersStore.isTrashView()
        ? "trash"
        : drawersStore.isSharedView()
          ? "shared"
          : folderId
            ? `folder=${encodeURIComponent(folderId)}`
            : "";
      const query = [params.toString(), own].filter(Boolean).join("&");
      return (
        window.location.pathname +
        (query ? `?${query}` : "") +
        window.location.hash
      );
    };
    const current = () =>
      window.location.pathname + window.location.search + window.location.hash;

    // Open what the address asks for once the files are there
    let applied = false;
    const applyUrl = () => {
      const { trash, shared, folder } = read();
      if (trash) drawersStore.openTrash();
      else if (shared && drawersStore.hasShared())
        void drawersStore.openShared();
      else drawersStore.setCurrentFolder(folder);
    };
    let lastView = "";
    /** Following Back/Forward: fix up the address rather than add a step. */
    let popping = false;
    const onChange = () => {
      if (!drawersStore.isReady()) {
        applied = false;
        return;
      }
      if (!applied) {
        applied = true;
        applyUrl();
        lastView = urlFor();
        if (lastView !== current()) history.replaceState(null, "", lastView);
        return;
      }
      const next = urlFor();
      if (next === lastView) return;
      lastView = next;
      if (next === current()) return;
      if (popping) history.replaceState(null, "", next);
      else history.pushState(null, "", next);
    };
    const onPop = () => {
      if (!drawersStore.isReady()) return;
      lastView = current();
      popping = true;
      applyUrl();
      popping = false;
    };
    const unsubscribe = drawersStore.subscribe(onChange);
    window.addEventListener("popstate", onPop);
    onChange();
    return () => {
      unsubscribe();
      window.removeEventListener("popstate", onPop);
    };
  }, []);
}
