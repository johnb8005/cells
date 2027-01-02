// Opening files in Letter that weren't made in it: Markdown, Word (.docx)
// and the many ".doc" files that are really .docx or Word web pages.
// Drawers links here with /docs?drawersFile=<id> for files kept in this
// browser (vault files use /docs?vaultFile=<id>, see vault.ts).
import { readDrawersFile } from "@desk/platform/storage/drawersBlobs";
import {
  sniffFile,
  type SniffedFormat,
} from "@desk/platform/storage/fileSniff";
import { documentStore } from "./documentStore";
import { docxToDocument } from "./editor/docx";
import type { HeaderFooter, PageSetup } from "./types";
import { markdownToHtml, sanitizeHtml } from "./editor/html";

/** A file Letter can't turn into a document; the message is for the user. */
export class UnsupportedFileError extends Error {}

/** The document title for a file name: the name without its extension. */
export function titleFromName(name: string): string {
  return (
    name.replace(/\.(docx?|md|markdown|txt)$/i, "").trim() ||
    "Untitled Document"
  );
}

/** A .md, .doc or .docx file as editor HTML, and what the file really was. */
export async function fileToDocument(file: File): Promise<{
  content: string;
  format: SniffedFormat;
  headerFooter?: HeaderFooter;
  pageSetup?: PageSetup;
}> {
  const format = await sniffFile(file);
  switch (format) {
    case "zip":
      return { ...(await docxToDocument(await file.arrayBuffer())), format };
    case "html":
      // Word's "Web page" format, often saved as .doc
      return { content: sanitizeHtml(await file.text()), format };
    case "text":
      return { content: markdownToHtml(await file.text()), format };
    case "ole":
      throw new UnsupportedFileError(
        `“${file.name}” is an old Word 97-2003 file, which Letter can't read yet. Save it as .docx in Word and try again.`,
      );
    case "rtf":
      throw new UnsupportedFileError(
        `“${file.name}” is a Rich Text (RTF) file, which Letter can't read yet. Save it as .docx and try again.`,
      );
    default:
      throw new UnsupportedFileError(`Letter can't read “${file.name}”.`);
  }
}

/**
 * Open a file kept in Drawers in this browser as a new document (a copy:
 * the Drawers file doesn't change). Throws UnsupportedFileError with a
 * message for the user.
 */
export async function openDrawersFile(id: string): Promise<void> {
  const file = await readDrawersFile(id);
  if (!file)
    throw new UnsupportedFileError("Couldn't find this file in Drawers.");
  await openFileAsDocument(file);
}

/**
 * Open a file as a new document (a copy: the file doesn't change): one from
 * Drawers, or one another app opened with Desk on Android. Throws
 * UnsupportedFileError with a message for the user.
 */
export async function openFileAsDocument(file: File): Promise<void> {
  let content: string;
  let headerFooter: HeaderFooter | undefined;
  let pageSetup: PageSetup | undefined;
  try {
    ({ content, headerFooter, pageSetup } = await fileToDocument(file));
  } catch (e) {
    if (e instanceof UnsupportedFileError) throw e;
    console.error("Failed to open the file in Letter:", e);
    throw new UnsupportedFileError(`Couldn't read “${file.name}”.`);
  }
  const now = Date.now();
  documentStore.loadDocument({
    id: `doc_${crypto.randomUUID()}`,
    title: titleFromName(file.name),
    content,
    headerFooter,
    pageSetup,
    createdAt: now,
    updatedAt: now,
  });
}
