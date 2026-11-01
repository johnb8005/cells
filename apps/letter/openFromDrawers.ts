// Opening a Drawers file in Letter: Drawers links to /docs?drawersFile=<id>,
// and Letter reads that file (from this browser or the vault, whichever
// Drawers uses) and turns it into a document.
import {
  readDrawersFile,
  savedBackend,
} from "@desk/platform/storage/drawersBlobs";
import { sniffFile } from "@desk/platform/storage/fileSniff";
import { docxToHtml } from "./editor/docx";
import { markdownToHtml, sanitizeHtml } from "./editor/html";

export const DRAWERS_FILE_PARAM = "drawersFile";

/** A file Letter can't turn into a document, with a message for the user. */
export class UnsupportedFileError extends Error {}

/** The Drawers file id this page was opened with, if any. */
export function drawersFileParam(search = window.location.search): string | null {
  return new URLSearchParams(search).get(DRAWERS_FILE_PARAM);
}

/** The document title for a file name: the name without its extension. */
export function titleFromName(name: string): string {
  return name.replace(/\.(docx?|md|markdown|txt)$/i, "") || "Untitled Document";
}

/** A .md, .doc or .docx file as editor HTML. */
export async function fileToHtml(file: File): Promise<string> {
  const format = await sniffFile(file);
  switch (format) {
    case "zip":
      return docxToHtml(await file.arrayBuffer());
    case "html":
      // Word's "Web page" format, often saved as .doc
      return sanitizeHtml(await file.text());
    case "text":
      return markdownToHtml(await file.text());
    case "ole":
      throw new UnsupportedFileError(
        `"${file.name}" is an old Word 97-2003 file, which Letter can't read yet. Save it as .docx in Word and try again.`,
      );
    case "rtf":
      throw new UnsupportedFileError(
        `"${file.name}" is a Rich Text (RTF) file, which Letter can't read yet. Save it as .docx and try again.`,
      );
    default:
      throw new UnsupportedFileError(
        `Letter can't read "${file.name}".`,
      );
  }
}

/** Read a Drawers file from wherever Drawers keeps files on this device. */
export async function readFromDrawers(id: string): Promise<File | null> {
  return savedBackend() === "zk"
    ? (await import("@desk/zk/zkFiles")).readVaultFile(id)
    : readDrawersFile(id);
}

/** Read and convert a Drawers file. Errors carry a message for the user. */
export async function openFromDrawers(
  id: string,
): Promise<{ title: string; html: string }> {
  const file = await readFromDrawers(id);
  if (!file)
    throw new UnsupportedFileError(
      savedBackend() === "zk"
        ? "Couldn't open this file from your vault. Unlock the vault in Drawers and try again."
        : "Couldn't find this file in Drawers.",
    );
  try {
    return { title: titleFromName(file.name), html: await fileToHtml(file) };
  } catch (e) {
    if (e instanceof UnsupportedFileError) throw e;
    console.error("Failed to open Drawers file in Letter:", e);
    throw new UnsupportedFileError(`Couldn't read "${file.name}".`);
  }
}
