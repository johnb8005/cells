// Opening Markdown files from Drawers in Notes. Drawers links here with
// /notes?drawersFile=<id> for files kept in this browser and
// /notes?vaultFile=<id> for files in the vault.
//
// A note that is already in Notes (Drawers shows them in the vault's "Notes"
// folder) opens as itself. Any other file opens as a new note, a copy: the
// file in Drawers doesn't change, and the note syncs to the vault like the
// others.
import { readDrawersFile } from "@desk/platform/storage/drawersBlobs";
import { sessionLibrary } from "@desk/zk/zkLibrary";
import { markdownFileToNote } from "./markdown";
import { notesStore } from "./notesStore";
import { NOTE_DOC_PREFIX, NOTES_LIBRARY, notesSync } from "./vault";

/** A Drawers file Notes couldn't open; the message is for the user. */
export class OpenFileError extends Error {}

/** The file as a new note, or the note opened from it before. Its id. */
export function openAsNote(name: string, text: string): string {
  const fields = markdownFileToNote(name, text);
  const same = notesStore
    .list()
    .find((n) => n.title === fields.title && n.body === fields.body);
  return (same ?? notesStore.add(fields)).id;
}

/** A file kept in Drawers in this browser, as a new note. Its id. */
export async function openDrawersFile(id: string): Promise<string> {
  const file = await readDrawersFile(id);
  if (!file) throw new OpenFileError("Couldn't find this file in Drawers.");
  return openAsNote(file.name, await file.text());
}

/**
 * A vault file as a note: the note it already is, or a new one. Its id, or
 * null when the vault is locked or the file can't be read.
 */
export async function openVaultFile(fileId: string): Promise<string | null> {
  const known = notesSync.noteForFile(fileId);
  if (known) return known;
  const lib = sessionLibrary(NOTES_LIBRARY);
  const opened = await lib?.open(fileId).catch((e) => {
    console.error("Couldn't read the vault file:", e);
    return null;
  });
  if (!opened) return null;
  const { doc, data } = opened;
  // A note not synced to this device yet: sync brings it with its own id
  if (!doc.sharedBy && doc.docId.startsWith(NOTE_DOC_PREFIX)) {
    await notesSync.syncNow();
    const id = doc.docId.slice(NOTE_DOC_PREFIX.length);
    if (notesStore.get(id)) return id;
  }
  return openAsNote(doc.name, new TextDecoder().decode(data));
}
