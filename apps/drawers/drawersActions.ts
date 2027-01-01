import { saveBlob } from "@desk/platform/saveFile";
import { createContext, useContext } from "react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { openInShell } from "@desk/platform/shellHost";
import { drawersStore, type UploadItem } from "./drawersStore";
import { openWithApp, type OpenWithApp } from "./drawersUtils";
import type { DriveFile } from "./types";

/** UI-level actions shared by the file list, sidebar, context menu and preview. */
export interface DrawersUi {
  /** Folders open; Markdown opens in Notes, .ics in Calendar; other files preview. */
  openFile(file: DriveFile): void;
  /** Show the file in the preview, whatever app opens it. */
  previewFile(file: DriveFile): void;
  requestDelete(ids: string[]): void;
  requestMove(ids: string[]): void;
  openContextMenu(
    e: React.MouseEvent | MouseEvent,
    fileId: string | null,
  ): void;
  pickUpload(): void;
  /** Pick a folder from the computer and upload it with everything inside. */
  pickFolderUpload(): void;
  /** Open the vault dialog (unlock, create, lock). */
  openVault(): void;
  /** Scan paper with the camera into a PDF in the current folder. */
  openScanner(): void;
  /** Share a vault file by link (or say why it can't be). */
  shareFile(file: DriveFile): void;
}

/** Whether "Share…" applies to this item: one of this vault's own files. */
export function canShare(file: DriveFile): boolean {
  return (
    file.type === "file" &&
    !file.sharedBy &&
    !file.trashedAt &&
    !drawersStore.isTrashView() &&
    !drawersStore.isSharedView()
  );
}

export const DrawersUiContext = createContext<DrawersUi | null>(null);

export function useDrawersUi(): DrawersUi {
  const ui = useContext(DrawersUiContext);
  if (!ui) throw new Error("useDrawersUi must be used inside DrawersApp");
  return ui;
}

export const DRAG_MIME = "application/x-drawers-ids";

export function hasExternalFiles(e: React.DragEvent | DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return (
    !!types &&
    Array.from(types).includes("Files") &&
    !Array.from(types).includes(DRAG_MIME)
  );
}

export function readDraggedIds(e: React.DragEvent): string[] {
  try {
    return JSON.parse(e.dataTransfer.getData(DRAG_MIME) || "[]");
  } catch {
    return [];
  }
}

export async function downloadFiles(files: DriveFile[]): Promise<void> {
  // Folders come down as one .zip with everything inside, like Drive
  if (files.some((f) => f.type === "folder")) return downloadZip(files);
  if (IS_DESKTOP) return saveToDisk(files);
  for (const file of files) {
    const blob = await drawersStore.getBlob(file.id);
    if (!blob) {
      drawersStore.showNotice("error", missingBody(file));
      continue;
    }
    saveBlob(blob, file.name);
  }
}

function missingBody(file: DriveFile): string {
  return drawersStore.isOffline()
    ? `"${file.name}" isn't available offline yet`
    : `"${file.name}" has no stored content`;
}

/** The name a .zip of these items gets: the folder's name for one folder. */
export function zipName(files: DriveFile[]): string {
  if (files.length === 1) return `${files[0].name}.zip`;
  const folder = drawersStore.getCurrentFolder();
  return `${folder?.name ?? "My Drawers"}.zip`;
}

/** Every file under these items, with its path inside the .zip. Empty folders are kept. */
export function zipEntries(
  files: DriveFile[],
): { path: string; file: DriveFile }[] {
  const entries: { path: string; file: DriveFile }[] = [];
  const walk = (item: DriveFile, prefix: string) => {
    const path = prefix + item.name;
    entries.push({
      path: item.type === "folder" ? path + "/" : path,
      file: item,
    });
    if (item.type === "folder")
      for (const child of drawersStore.getChildren(item.id))
        walk(child, path + "/");
  };
  for (const f of files) walk(f, "");
  return entries;
}

async function downloadZip(files: DriveFile[]): Promise<void> {
  const name = zipName(files);
  const entries = zipEntries(files);
  const count = entries.filter((e) => e.file.type === "file").length;
  drawersStore.showNotice(
    "success",
    `Zipping ${count} ${count === 1 ? "file" : "files"}…`,
  );
  try {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const missing: string[] = [];
    for (const entry of entries) {
      if (entry.file.type === "folder") {
        zip.folder(entry.path);
        continue;
      }
      const blob = await drawersStore.getBlob(entry.file.id);
      if (blob)
        zip.file(entry.path, blob, { date: new Date(entry.file.updatedAt) });
      else missing.push(entry.file.name);
    }
    const blob = await zip.generateAsync({ type: "blob" });
    if (IS_DESKTOP) {
      const { pickSavePath, safeFileName, writeFileBytes } =
        await import("@desk/platform/desktopFiles");
      const path = await pickSavePath(safeFileName(name), [], "Download");
      if (!path) return;
      await writeFileBytes(path, new Uint8Array(await blob.arrayBuffer()));
      drawersStore.showNotice("success", `Saved "${name}"`);
    } else {
      saveBlob(blob, name);
    }
    if (missing.length)
      drawersStore.showNotice(
        "error",
        `${missing.length === 1 ? `"${missing[0]}" was` : `${missing.length} files were`} left out: ${drawersStore.isOffline() ? "not available offline yet" : "no stored content"}`,
      );
  } catch (e) {
    console.error("Failed to zip:", e);
    drawersStore.showNotice("error", `Couldn't make "${name}"`);
  }
}

/**
 * Files and folders dragged in from the computer, with paths for what's
 * inside folders. Browsers only expose folders through the entries API.
 */
export async function readDroppedItems(
  dataTransfer: DataTransfer,
): Promise<UploadItem[]> {
  const entries = Array.from(dataTransfer.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);
  if (!entries.some((e) => e.isDirectory))
    return Array.from(dataTransfer.files);
  const out: UploadItem[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string) => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      out.push(prefix ? { file, path: prefix + file.name } : file);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries hands back at most 100 at a time
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const entry of entries) await walk(entry, "");
  return out;
}

/** Files from a folder picker (`webkitdirectory`), keeping their folders. */
export function pickedFolderItems(files: File[]): UploadItem[] {
  return files.map((file) =>
    file.webkitRelativePath ? { file, path: file.webkitRelativePath } : file,
  );
}

/**
 * Desktop app: save files to disk with the system dialogs. One file asks
 * where to save it; several go into a folder the user picks.
 */
async function saveToDisk(files: DriveFile[]): Promise<void> {
  if (files.length === 0) return;
  const { joinPath, pickFolder, pickSavePath, safeFileName, writeFileBytes } =
    await import("@desk/platform/desktopFiles");
  let targets: string[];
  if (files.length === 1) {
    const path = await pickSavePath(
      safeFileName(files[0].name),
      [],
      "Download",
    );
    if (!path) return;
    targets = [path];
  } else {
    const folder = await pickFolder(`Download ${files.length} files to`);
    if (!folder) return;
    targets = files.map((f) => joinPath(folder, safeFileName(f.name)));
  }
  let saved = 0;
  for (const [i, file] of files.entries()) {
    const blob = await drawersStore.getBlob(file.id);
    if (!blob) {
      drawersStore.showNotice("error", missingBody(file));
      continue;
    }
    try {
      await writeFileBytes(
        targets[i],
        new Uint8Array(await blob.arrayBuffer()),
      );
      saved++;
    } catch (e) {
      console.error("Failed to save", targets[i], e);
      drawersStore.showNotice("error", `Couldn't save "${file.name}" there`);
    }
  }
  if (saved > 0)
    drawersStore.showNotice(
      "success",
      saved === 1
        ? `Saved "${files.length === 1 ? files[0].name : "1 file"}"`
        : `Saved ${saved} files`,
    );
}

/**
 * Open a file in the app that edits it: spreadsheets in Cells, documents in
 * Letter, Markdown in Notes, .ics in Calendar, PDFs in Reader. The app reads the file itself on load. From the vault, the app
 * opens the vault entry and saves back to it; from this browser, it imports
 * a copy.
 */
export function openWith(file: DriveFile): void {
  const app = openWithApp(file);
  if (!app) return;
  const url = openWithUrl(file, app, drawersStore.getStorageKind());
  // In the Desk shell the file opens in a new tab, next to Drawers
  if (!openInShell(url, BASE_PATH)) window.location.href = url;
}

const APP_PATHS: Record<OpenWithApp, string> = {
  cells: "cells",
  letter: "docs",
  notes: "notes",
  calendar: "calendar",
  reader: "reader",
};

export function openWithUrl(
  file: DriveFile,
  app: OpenWithApp,
  storage: "local" | "zk",
): string {
  const path = `${BASE_PATH}/${APP_PATHS[app]}`;
  if (storage === "zk")
    return `${path}?${new URLSearchParams({ vaultFile: file.id })}`;
  const params = new URLSearchParams({ drawersFile: file.id });
  // Cells imports into a new workbook with this id
  if (app === "cells")
    params.set(
      "id",
      "wb_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    );
  return `${path}?${params}`;
}
