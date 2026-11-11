// Cells in the desktop app: a workbook is a file on disk. Open, Save and
// Save As use the system dialogs; .xlsx is the native format, .csv saves the
// sheet on screen. The browser database stays as a working copy only: the
// file is what's opened next time.
//
// A window shows one workbook. /cells?file=<path> opens a file in it;
// /cells with no file is a new, untitled workbook.
import { store } from "./engine/store";
import { storage } from "./engine/storage";
import { renameSheet } from "./engine/sheetOps";
import { chartStore } from "./charts/chartStore";
import {
  importSpreadsheetFile,
  sheetNameFromFile,
  UnsupportedSpreadsheetError,
} from "./engine/importFile";
import { setWorkbookNameQuietly, workbookName } from "./vault";
import {
  addRecentFile,
  appUrl,
  confirmDialog,
  extensionOf,
  fileNameOf,
  folderOf,
  openWindow,
  pickFilesToOpen,
  pickSavePath,
  readFileBytes,
  removeRecentFile,
  safeFileName,
  showError,
  stemOf,
  writeFileBytes,
  type FileFilter,
} from "@desk/platform/desktopFiles";

export const OPEN_FILTERS: FileFilter[] = [
  { name: "Spreadsheets", extensions: ["xlsx", "xls", "csv", "tsv"] },
  { name: "All files", extensions: ["*"] },
];

export const SAVE_FILTERS: FileFilter[] = [
  { name: "Excel Workbook", extensions: ["xlsx"] },
  { name: "CSV, current sheet only", extensions: ["csv"] },
];

/** The formats Save writes back to; others (.xls, .tsv) need Save As. */
const SAVES_TO = ["xlsx", "csv"];

let path: string | null = null;
// A workbook opened from the vault or Drawers keeps its working copy (the
// vault copy follows it); a new one's is dropped when its window closes
let keepWorkingCopy = false;
let savedRevision = 0;
let chartRevision = 0;
let savedChartRevision = 0;
const listeners = new Set<() => void>();

chartStore.subscribe(() => {
  chartRevision++;
  notify();
});

function notify() {
  listeners.forEach((listener) => listener());
}

/** Call `listener` when the file or its saved state changes. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The file this window shows; null for an untitled workbook. */
export function filePath(): string | null {
  return path;
}

/** A workbook from the vault or Drawers: no file, kept as it changes. */
export function keepsWorkingCopy(): boolean {
  return !path && keepWorkingCopy;
}

/** The name in the window title: the file name, or the workbook's name. */
export function displayName(): string {
  return path ? fileNameOf(path) : workbookName();
}

/**
 * Changes that aren't in the file yet (or, untitled, anything at all). A
 * workbook from the vault or Drawers is kept in this app as it changes.
 */
export function isDirty(): boolean {
  if (!path && keepWorkingCopy) return false;
  return (
    store.getRevision() !== savedRevision ||
    chartRevision !== savedChartRevision
  );
}

function markSaved(revision = store.getRevision(), charts = chartRevision) {
  savedRevision = revision;
  savedChartRevision = charts;
  notify();
}

/** An untitled, untouched workbook: a file opened now can replace it. */
export function isBlank(): boolean {
  const { sheets } = store.getWorkbook();
  return (
    !path &&
    !isDirty() &&
    sheets.length === 1 &&
    sheets[0].cells.size === 0 &&
    chartStore.getAllCharts().length === 0
  );
}

/**
 * The working-copy id of a file: the same file reuses the same slot in the
 * browser database, so opening files doesn't fill it up.
 */
export function workbookIdForFile(filePath: string): string {
  // FNV-1a, enough to tell paths apart
  let hash = 0x811c9dc5;
  for (let i = 0; i < filePath.length; i++) {
    hash ^= filePath.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `wb_file_${(hash >>> 0).toString(36)}`;
}

/**
 * Start counting changes from the workbook as it is now: a new workbook, or
 * one opened from the vault or Drawers (`keep`: its working copy stays).
 */
export function startUntitled(keep = false): void {
  path = null;
  keepWorkingCopy = keep;
  markSaved();
}

/**
 * Read `filePath` into the open (new, empty) workbook. Returns false, after
 * telling the user, when it can't be read.
 */
export async function loadFile(filePath: string): Promise<boolean> {
  const name = fileNameOf(filePath);
  try {
    const bytes = await readFileBytes(filePath);
    const file = new File([bytes as BlobPart], name);
    if ((await importSpreadsheetFile(file)) === "rows")
      renameSheet(store.getActiveSheet().id, sheetNameFromFile(name));
  } catch (e) {
    console.error("Failed to open", filePath, e);
    removeRecentFile(filePath);
    await showError(
      e instanceof UnsupportedSpreadsheetError
        ? e.message
        : `Couldn't open “${name}”. It may have been moved or deleted.`,
    );
    return false;
  }
  path = filePath;
  keepWorkingCopy = false;
  setWorkbookNameQuietly(store.getWorkbook().id, stemOf(filePath));
  addRecentFile("cells", filePath);
  markSaved();
  return true;
}

/** Save to the file, or ask where when there's none yet. */
export async function save(): Promise<boolean> {
  if (!path || !SAVES_TO.includes(extensionOf(path))) return saveAs();
  return writeTo(path);
}

/** Ask where to save, then save there; this window then shows that file. */
export async function saveAs(): Promise<boolean> {
  const stem = path ? stemOf(path) : safeFileName(workbookName());
  const chosen = await pickSavePath(
    `${path ? folderOf(path) : ""}${stem}.xlsx`,
    SAVE_FILTERS,
  );
  if (!chosen) return false;
  const target = SAVES_TO.includes(extensionOf(chosen))
    ? chosen
    : `${chosen}.xlsx`;
  if (!(await writeTo(target))) return false;
  path = target;
  setWorkbookNameQuietly(store.getWorkbook().id, stemOf(target));
  const url = new URL(window.location.href);
  url.searchParams.set("file", target);
  window.history.replaceState({}, "", url);
  notify();
  return true;
}

// CSV keeps one sheet and no formatting: say so once per file
const warnedCsv = new Set<string>();

async function writeTo(target: string): Promise<boolean> {
  const csv = extensionOf(target) === "csv";
  if (
    csv &&
    store.getWorkbook().sheets.length > 1 &&
    !warnedCsv.has(target) &&
    !(await confirmDialog(
      `“${fileNameOf(target)}” is a CSV file, which keeps only the sheet on screen (“${store.getActiveSheet().name}”) and no formatting.\n\nSave as Excel Workbook (.xlsx) to keep every sheet.`,
      "Save as CSV",
      "Save sheet as CSV",
    ))
  )
    return false;
  if (csv) warnedCsv.add(target);
  // Edits made while the file is written stay unsaved
  const revision = store.getRevision();
  const charts = chartRevision;
  try {
    const { sheetToCsv, workbookToXlsx } = await import("./engine/xlsx");
    const data = csv
      ? sheetToCsv()
      : new Uint8Array(await (await workbookToXlsx()).arrayBuffer());
    await writeFileBytes(target, data);
  } catch (e) {
    console.error("Failed to save", target, e);
    await showError(
      `Couldn't save “${fileNameOf(target)}”. Check that the folder exists and you can write to it.`,
    );
    return false;
  }
  addRecentFile("cells", target);
  markSaved(revision, charts);
  return true;
}

/** A new, untitled workbook in a new window. */
export function newWorkbook(): void {
  void openWindow(appUrl("cells"), "Cells");
}

/** Pick spreadsheets with the system dialog and open them. */
export async function openFiles(): Promise<void> {
  const paths = await pickFilesToOpen(OPEN_FILTERS, "Open spreadsheet");
  paths.forEach((p, i) => openPath(p, i === 0));
}

/**
 * Open a spreadsheet file: in this window when it shows a blank untitled
 * workbook (and `here` allows it), otherwise in a new window.
 */
export function openPath(filePath: string, here = true): void {
  if (filePath === path) return;
  const url = appUrl("cells", { file: filePath });
  if (here && isBlank()) {
    void forgetUntitled().then(() => window.location.assign(url));
  } else {
    void openWindow(url, "Cells");
  }
}

/** Drop an untitled workbook's working copy (the window is closing). */
export async function forgetUntitled(): Promise<void> {
  if (path || keepWorkingCopy) return;
  await storage.deleteWorkbook(store.getWorkbook().id).catch(() => {});
}
