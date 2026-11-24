// Letter on the ZK Store vault: documents are saved as Word files in a
// "Letters" folder, so they also open in Drawers and on zk.nexys.io. The
// document in this browser stays the working copy; the vault copy follows it.
import { VaultDocSync } from "@desk/zk/zkDocSync";
import { sessionLibrary } from "@desk/zk/zkLibrary";
import { documentStore } from "./documentStore";
import { fileToDocument, titleFromName } from "./openFromDrawers";

export const LETTER_LIBRARY = {
  folderName: "Letters",
  extensions: [".docx"],
};

/** "Q3 plan.docx", with characters file systems refuse replaced. */
export function vaultFileName(title: string): string {
  const name = title.trim() || "Untitled Document";
  return `${name.replace(/[\\/:*?"<>|]/g, "-")}.docx`;
}

/** Set by live editing (live/index.ts), which follows the open document. */
export const liveHooks = {
  isLive: () => false,
};

export const letterSync = new VaultDocSync({
  app: "letter",
  ...LETTER_LIBRARY,
  // While live, this copy already has everyone's changes
  overwrite: () => liveHooks.isLive(),
  docId: () => documentStore.getDocument().id,
  serialize: async () => {
    const [{ Packer }, { htmlToDocx }] = await Promise.all([
      import("docx"),
      import("./editor/docx"),
    ]);
    const doc = documentStore.getDocument();
    const word = await htmlToDocx(
      doc.content,
      doc.title,
      doc.headerFooter,
      doc.pageSetup,
    );
    return { name: vaultFileName(doc.title), data: await Packer.toBlob(word) };
  },
});

/**
 * Make vault file `fileId` the open document. A Word file (.docx) is the
 * vault document itself: later saves go back to the same entry. Markdown and
 * other formats open as a new document (saving it adds a .docx to Letters),
 * so the original file keeps its format. Returns false when it can't be read
 * (locked, gone, or offline and never opened on this device); throws
 * UnsupportedFileError when the file isn't one Letter can read.
 *
 * The entry point other apps use: /docs?vaultFile=<file id>
 */
export async function openVaultDocument(fileId: string): Promise<boolean> {
  const lib = sessionLibrary(LETTER_LIBRARY);
  const opened = await lib?.open(fileId).catch((e) => {
    console.error("Failed to read vault document:", e);
    return null;
  });
  if (!opened) return false;
  const { doc, data } = opened;
  const file = new File([data], doc.name, { type: doc.mimeType ?? "" });
  const { content, format, headerFooter, pageSetup } =
    await fileToDocument(file);
  // A document shared to view only opens as a copy: saves can't go back
  const word = format === "zip" && /\.docx$/i.test(doc.name) && !doc.readOnly;
  documentStore.loadDocument({
    id: word ? doc.docId : `doc_${crypto.randomUUID()}`,
    title: titleFromName(doc.name),
    content,
    headerFooter,
    pageSetup,
    createdAt: doc.updatedAt,
    // The vault's time, so loading isn't taken for an edit to save back
    updatedAt: doc.updatedAt,
  });
  if (word) letterSync.opened(doc);
  else letterSync.refresh();
  return true;
}
