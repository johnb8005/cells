// Opening .ics files from Drawers in Calendar. Drawers links here with
// /calendar?drawersFile=<id> for files kept in this browser and
// /calendar?vaultFile=<id> for files in the vault.
//
// The events are imported into the calendar, like a file picked with
// Import: the file in Drawers doesn't change. The calendar's own file
// (Calendar/Calendar.ics in the vault) isn't imported into itself: opening
// it just shows the calendar.
import { readDrawersFile } from "@desk/platform/storage/drawersBlobs";
import { sessionLibrary, type ZkLibrary } from "@desk/zk/zkLibrary";
import { CALENDAR_DOC_ID, CALENDAR_LIBRARY } from "./vault";

/** A Drawers file Calendar couldn't open; the message is for the user. */
export class OpenFileError extends Error {}

/** The file Drawers asked for, from the address; null when none. */
export function fileFromAddress(
  search: string,
): { from: "drawers" | "vault"; id: string } | null {
  const params = new URLSearchParams(search);
  const drawers = params.get("drawersFile");
  if (drawers) return { from: "drawers", id: drawers };
  const vault = params.get("vaultFile");
  if (vault) return { from: "vault", id: vault };
  return null;
}

/** The address without the Drawers file, so a reload doesn't import it again. */
export function withoutFile(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("drawersFile");
  url.searchParams.delete("vaultFile");
  return url.toString();
}

/**
 * The file to import, or null when it's the calendar itself (nothing to
 * import). Throws OpenFileError when it can't be read.
 */
export async function readFileToImport(
  file: { from: "drawers" | "vault"; id: string },
  library: () => ZkLibrary | null = () => sessionLibrary(CALENDAR_LIBRARY),
): Promise<File | null> {
  if (file.from === "drawers") {
    const found = await readDrawersFile(file.id);
    if (!found) throw new OpenFileError("Couldn't find this file in Drawers.");
    return found;
  }
  const opened = await library()
    ?.open(file.id)
    .catch((e) => {
      console.error("Couldn't read the vault file:", e);
      return null;
    });
  if (!opened)
    throw new OpenFileError(
      "Couldn't open this file. Check your connection and try again.",
    );
  if (!opened.doc.sharedBy && opened.doc.docId === CALENDAR_DOC_ID) return null;
  return new File([opened.data], opened.doc.name, { type: "text/calendar" });
}
