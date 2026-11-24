// Cells on the ZK Store vault: workbooks are saved as .xlsx in a "Cells"
// folder, so they also open in Drawers and on zk.nexys.io. The workbook in
// this browser stays the working copy; the vault copy follows it.
import { VaultDocSync } from "@desk/zk/zkDocSync";
import { sessionLibrary, type VaultDoc } from "@desk/zk/zkLibrary";
import { zkSession } from "@desk/zk/zkSession";
import { store } from "./engine/store";
import { storage } from "./engine/storage";
import { formulaEngine } from "./engine/formulas";
import { renameSheet } from "./engine/sheetOps";
import { sniffFile } from "@desk/platform/storage/fileSniff";
import {
  assertReadable,
  importSpreadsheetFile,
  sheetNameFromFile,
} from "./engine/importFile";

export const CELLS_LIBRARY = {
  folderName: "Cells",
  extensions: [".xlsx", ".csv"],
};

const NAMES_KEY = "cells-workbook-names";
export const DEFAULT_WORKBOOK_NAME = "Untitled spreadsheet";

function names(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) || "{}");
  } catch {
    return {};
  }
}

const stem = (name: string) => name.replace(/\.(xlsx|xls|csv)$/i, "");

/** The open workbook's name (Cells has no title field; it's set in the vault sidebar). */
export function workbookName(id = store.getWorkbook().id): string {
  return (
    names()[id] || stem(cellsSync.savedName(id) ?? "") || DEFAULT_WORKBOOK_NAME
  );
}

export function setWorkbookName(name: string, id = store.getWorkbook().id) {
  setWorkbookNameQuietly(id, name);
  // A rename is a change: the vault copy follows
  cellsSync.changed();
}

/** Set by live editing (live/index.ts), which follows the open document. */
export const liveHooks = {
  isLive: () => false,
  /** The workbook is about to be replaced by a copy read from the vault. */
  beforeReload: () => {},
  afterReload: () => {},
};

export const cellsSync = new VaultDocSync({
  app: "cells",
  ...CELLS_LIBRARY,
  overwrite: () => liveHooks.isLive(),
  docId: () => store.getWorkbook().id,
  serialize: async () => {
    const { workbookToXlsx } = await import("./engine/xlsx");
    return { name: `${workbookName()}.xlsx`, data: await workbookToXlsx() };
  },
});

/** Where to go to open a vault file (see openVaultFile). */
export function vaultFileUrl(doc: VaultDoc): string {
  return `${location.pathname}?vaultFile=${encodeURIComponent(doc.id)}`;
}

/**
 * Open vault file `fileId` as workbook `workbookId` (by default the file's
 * own document id, so saves go back to the same vault entry; a CSV or .xls
 * opens as a copy). Throws UnsupportedSpreadsheetError for files Cells
 * can't read. This browser's copy of that workbook is replaced. Returns the
 * workbook id; "locked" when the vault needs signing in first; null when
 * the file can't be read (gone, or offline and never opened here).
 *
 * The entry point other apps use: /cells?vaultFile=<file id>
 */
export async function openVaultFile(
  fileId: string,
  workbookId?: string,
): Promise<string | "locked" | null> {
  if (!(await zkSession.restore())) return "locked";
  const lib = sessionLibrary(CELLS_LIBRARY);
  const opened = await lib?.open(fileId).catch((e) => {
    console.error("Failed to read vault file:", e);
    return null;
  });
  if (!opened) return null;
  const { doc, data } = opened;
  const file = new File([data], doc.name, { type: doc.mimeType ?? "" });
  // Only a real .xlsx is the vault file itself; anything else (CSV, an
  // .xls) opens as a copy, so saving doesn't change the original's format
  const format = await sniffFile(file);
  assertReadable(file, format);
  // A document shared to view only opens as a copy too: saves can't go back
  const bound = format === "zip" && /\.xlsx$/i.test(doc.name) && !doc.readOnly;
  workbookId ??= bound ? doc.docId : `wb_${crypto.randomUUID()}`;

  liveHooks.beforeReload();
  await storage.deleteWorkbook(workbookId);
  store.createNewWorkbook(workbookId);
  await formulaEngine.initialize();
  formulaEngine.loadWorkbook();
  if ((await importSpreadsheetFile(file, format)) === "rows")
    renameSheet(store.getActiveSheet().id, sheetNameFromFile(doc.name));
  await storage.save();
  setWorkbookNameQuietly(workbookId, doc.name);
  if (bound) cellsSync.opened(doc);
  else cellsSync.refresh();
  liveHooks.afterReload();
  return workbookId;
}

export function setWorkbookNameQuietly(id: string, name: string) {
  try {
    localStorage.setItem(
      NAMES_KEY,
      JSON.stringify({ ...names(), [id]: stem(name) }),
    );
  } catch {
    // Storage full: the name lasts until the next reload
  }
}
