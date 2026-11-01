// Letter on the ZK Store vault: documents are saved as Word files in a
// "Letters" folder, so they also open in Drawers and on zk.nexys.io. The
// document in this browser stays the working copy; the vault copy follows it.
import { VaultDocSync } from "@desk/zk/zkDocSync";
import { sessionLibrary } from "@desk/zk/zkLibrary";
import { documentStore } from "./documentStore";

export const LETTER_LIBRARY = {
  folderName: "Letters",
  extensions: [".docx"],
};

/** "Q3 plan.docx", with characters file systems refuse replaced. */
export function vaultFileName(title: string): string {
  const name = title.trim() || "Untitled Document";
  return `${name.replace(/[\\/:*?"<>|]/g, "-")}.docx`;
}

export const letterSync = new VaultDocSync({
  app: "letter",
  ...LETTER_LIBRARY,
  docId: () => documentStore.getDocument().id,
  serialize: async () => {
    const [{ Packer }, { htmlToDocx }] = await Promise.all([
      import("docx"),
      import("./editor/docx"),
    ]);
    const doc = documentStore.getDocument();
    const word = await htmlToDocx(doc.content, doc.title);
    return { name: vaultFileName(doc.title), data: await Packer.toBlob(word) };
  },
});

/**
 * Make vault file `fileId` the open document; later saves go back to the
 * same vault entry. Returns false when it can't be read (locked, gone, or
 * offline and never opened on this device).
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
  const { docxToHtml } = await import("./editor/docx");
  const content = await docxToHtml(opened.data);
  documentStore.loadDocument({
    id: opened.doc.docId,
    title: opened.doc.name.replace(/\.docx$/i, ""),
    content,
    createdAt: opened.doc.updatedAt,
    // The vault's time, so loading isn't taken for an edit to save back
    updatedAt: opened.doc.updatedAt,
  });
  letterSync.opened(opened.doc);
  return true;
}
