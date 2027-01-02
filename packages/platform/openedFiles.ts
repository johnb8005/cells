// Files another app opened with Desk on Android ("Open with", Share). The
// Android app's server copies each one into its cache under a random id and
// serves it back from /opened/<id> on this page's own origin (see
// mobile/modules/desk-server). The app then opens the right Desk app on
// ?appFile=<id>&name=<file name>: Reader for a PDF, Cells for a spreadsheet,
// Letter for a Word document and Notes for Markdown (mobile/apps.ts).
//
// The copies are dropped when the app starts again, so an address that comes
// back later finds nothing: each app opens the file once, as a copy of its
// own, and takes the address off.

/** A file the Android app holds for this page. */
export interface OpenedFile {
  id: string;
  name: string;
}

/** The file this address names (?appFile=<id>&name=), or null. */
export function openedFileFromSearch(
  search: string,
  fallbackName = "Document",
): OpenedFile | null {
  const params = new URLSearchParams(search);
  const id = params.get("appFile");
  // Only the app server's own ids
  if (!id || !/^[0-9a-f]{32}$/.test(id)) return null;
  return { id, name: params.get("name") || fallbackName };
}

/** A file the Android app no longer has; the message is for the user. */
export class OpenedFileGoneError extends Error {
  constructor(name: string) {
    super(
      `“${name}” isn't available any more. Open it with Desk again from the app it's in.`,
    );
  }
}

/** The file's bytes, from the Android app's server. */
export async function readOpenedFile(
  file: OpenedFile,
  type = "",
): Promise<File> {
  const res = await fetch(`/opened/${file.id}`).catch(() => null);
  if (!res?.ok) throw new OpenedFileGoneError(file.name);
  return new File([await res.blob()], file.name, { type });
}

/**
 * Takes ?appFile= and &name= off this page's address, so a reload doesn't
 * open the file a second time.
 */
export function clearOpenedFileFromAddress(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("appFile")) return;
  url.searchParams.delete("appFile");
  url.searchParams.delete("name");
  history.replaceState(history.state, "", url);
}
