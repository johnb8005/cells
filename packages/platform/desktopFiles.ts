// Files on disk for the desktop app (Tauri): the system Open and Save
// dialogs, reading and writing the files they pick, the window title, the
// "Save changes?" question, and the recent files list. The Tauri modules are
// loaded on first use, so the web build never downloads them.
//
// The path helpers and the recent files list are plain TypeScript, so they
// are tested without Tauri (see __tests__/desktopFiles.test.ts).
import { ROUTE_BASE } from "./config";
import { IN_SHELL, closeThisTab, onTabClose, openInShell } from "./shellHost";

/** The apps that open files from disk. */
export type FileApp = "cells" | "letter";

export interface FileFilter {
  name: string;
  extensions: string[];
}

/** The file types each app opens, and the route it opens them on. */
export const FILE_APPS: Record<
  FileApp,
  { name: string; route: string; extensions: string[] }
> = {
  cells: {
    name: "Cells",
    route: "/cells",
    extensions: ["xlsx", "xls", "csv", "tsv"],
  },
  letter: {
    name: "Letters",
    route: "/docs",
    extensions: ["docx", "md", "markdown", "txt"],
  },
};

// ---------- paths ----------

/** "Budget.xlsx" for "/home/ann/Budget.xlsx" (or a Windows path). */
export function fileNameOf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The extension in lower case without the dot: "xlsx"; "" when none. */
export function extensionOf(path: string): string {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** The file name without its extension: "Budget". */
export function stemOf(path: string): string {
  const name = fileNameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** The folder a file is in, with its trailing separator; "" for a bare name. */
export function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut >= 0 ? path.slice(0, cut + 1) : "";
}

/** A name that's safe as a file name on every system. */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "-").trim() || "Untitled";
}

/** The app that opens this file, by its extension; null for other files. */
export function appForFile(path: string): FileApp | null {
  const ext = extensionOf(path);
  for (const app of Object.keys(FILE_APPS) as FileApp[]) {
    if (FILE_APPS[app].extensions.includes(ext)) return app;
  }
  return null;
}

/** The address that opens `path` in its app (null when no app opens it). */
export function fileUrl(path: string): string | null {
  const app = appForFile(path);
  return app && appUrl(app, { file: path });
}

/** The address of an app, with query parameters. */
export function appUrl(app: FileApp, params: Record<string, string> = {}) {
  const query = new URLSearchParams(params).toString();
  return `${ROUTE_BASE}${FILE_APPS[app].route}${query ? `?${query}` : ""}`;
}

/**
 * The window title: the file name, a leading "*" while it has unsaved
 * changes (like other Linux apps), then the app.
 */
export function windowTitle(name: string, dirty: boolean, appName: string) {
  return `${dirty ? "*" : ""}${name} — ${appName}`;
}

// ---------- recent files ----------

export interface RecentFile {
  path: string;
  app: FileApp;
  /** When it was last opened or saved (ms since epoch) */
  at: number;
}

const RECENT_KEY = "desk-recent-files";
export const MAX_RECENT = 12;

export function recentFiles(app?: FileApp): RecentFile[] {
  let list: RecentFile[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    if (Array.isArray(parsed)) list = parsed;
  } catch {
    // unreadable: start over
  }
  return list
    .filter((f) => f && typeof f.path === "string" && FILE_APPS[f.app])
    .filter((f) => !app || f.app === app);
}

function storeRecent(list: RecentFile[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {
    // storage full or unavailable: the list just isn't kept
  }
  window.dispatchEvent(new Event(RECENT_KEY));
}

/** Put `path` at the top of the recent files. */
export function addRecentFile(app: FileApp, path: string, at = Date.now()) {
  storeRecent([
    { path, app, at },
    ...recentFiles().filter((f) => f.path !== path),
  ]);
}

/** Take a file off the list (it was moved or deleted). */
export function removeRecentFile(path: string) {
  storeRecent(recentFiles().filter((f) => f.path !== path));
}

/** Call `listener` when the recent files change, in any window. */
export function onRecentFilesChange(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === RECENT_KEY) listener();
  };
  window.addEventListener(RECENT_KEY, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(RECENT_KEY, listener);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------- Tauri ----------

const dialog = () => import("@tauri-apps/plugin-dialog");
const fs = () => import("@tauri-apps/plugin-fs");
const tauriWindow = () => import("@tauri-apps/api/window");

/** The system Open dialog; the picked paths (none when cancelled). */
export async function pickFilesToOpen(
  filters: FileFilter[],
  title = "Open",
): Promise<string[]> {
  const picked = await (
    await dialog()
  ).open({ title, multiple: true, directory: false, filters });
  if (!picked) return [];
  return Array.isArray(picked) ? picked : [picked];
}

/** The system Save dialog; the chosen path, or null when cancelled. */
export async function pickSavePath(
  defaultPath: string,
  filters: FileFilter[],
  title = "Save As",
): Promise<string | null> {
  return (await dialog()).save({ title, defaultPath, filters });
}

/** The system folder picker; the chosen folder, or null when cancelled. */
export async function pickFolder(
  title = "Choose a folder",
): Promise<string | null> {
  const picked = await (
    await dialog()
  ).open({ title, directory: true, multiple: false });
  return typeof picked === "string" ? picked : null;
}

/** `name` inside `folder`, with the folder's own separator. */
export function joinPath(folder: string, name: string): string {
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.endsWith(sep) ? folder + name : folder + sep + name;
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  return (await fs()).readFile(path);
}

export async function writeFileBytes(
  path: string,
  data: Uint8Array | string,
): Promise<void> {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  await (await fs()).writeFile(path, bytes);
}

/** A native message box with an OK button. */
export async function showError(message: string, title = "Desk") {
  await (await dialog()).message(message, { title, kind: "error" });
}

/** A native OK/Cancel question; true for OK (`okLabel`). */
export async function confirmDialog(
  message: string,
  title: string,
  okLabel = "OK",
): Promise<boolean> {
  const answer = await (
    await dialog()
  ).message(message, {
    title,
    kind: "warning",
    buttons: { ok: okLabel, cancel: "Cancel" },
  });
  return answer === okLabel || answer === "Ok";
}

/**
 * Ask whether to save `name` before it's closed. "cancel" when the user
 * wants to keep working (also when the dialog is dismissed).
 */
export async function askToSaveChanges(
  name: string,
): Promise<"save" | "discard" | "cancel"> {
  const answer = await (
    await dialog()
  ).message(
    `Save changes to “${name}” before closing?\n\nIf you don't save, your changes will be lost.`,
    {
      title: "Unsaved changes",
      kind: "warning",
      buttons: { yes: "Save", no: "Don't Save", cancel: "Cancel" },
    },
  );
  if (answer === "Save" || answer === "Yes") return "save";
  if (answer === "Don't Save" || answer === "No") return "discard";
  return "cancel";
}

export async function setWindowTitle(title: string) {
  document.title = title;
  // In a shell tab the title names the tab; the shell titles the window
  if (IN_SHELL) return;
  await (await tauriWindow()).getCurrentWindow().setTitle(title);
}

/** Close this window, asking about unsaved changes first (see onCloseRequested). */
export async function closeWindow() {
  if (closeThisTab()) return;
  await (await tauriWindow()).getCurrentWindow().close();
}

/**
 * Run `beforeClose` when this window is about to close; it returns false to
 * keep the window open. Returns a function that stops listening.
 */
export async function onWindowClose(
  beforeClose: () => Promise<boolean>,
): Promise<() => void> {
  // In a shell tab: asked when the tab closes, and when the window does
  if (IN_SHELL) return onTabClose(beforeClose);
  return (await tauriWindow())
    .getCurrentWindow()
    .onCloseRequested(async (event) => {
      if (!(await beforeClose())) event.preventDefault();
    });
}

/** Open `url` (an app address, see appUrl) in a new window. */
export async function openWindow(url: string, title = "Desk") {
  // In the Desk shell a new window is a new tab
  if (openInShell(url, ROUTE_BASE)) return;
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const label = `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const win = new WebviewWindow(label, {
    url,
    title,
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 360,
  });
  win.once("tauri://error", (e) => console.error("New window failed:", e));
}

/** The files Desk was started with ("Open with Desk"); each is handed out once. */
export async function takeLaunchFiles(): Promise<string[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string[]>("take_launch_files");
}
