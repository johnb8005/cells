// Where Reader gets a PDF from. Other apps link here by address, and the
// address stays, so a reload (or a tab that comes back after a restart)
// opens the same document again; Reader never changes the file.
//
//   /reader?drawersFile=<id>   a file Drawers keeps in this browser
//   /reader?vaultFile=<id>     a file in the vault (Drawers, or the list here)
//   /reader?file=<path>        a file on disk (desktop app: a double-click)
//   /reader?appFile=<id>&name= a PDF another app opened with Desk (Android
//                              app: "Open with", Share), kept by the app's
//                              server until it restarts
//
// A PDF picked with Open or dropped on the window has no address: it's read
// from memory, and a reload goes back to the start screen.
import { readDrawersFile } from "@desk/platform/storage/drawersBlobs";
import { sessionLibrary, type VaultDoc } from "@desk/zk/zkLibrary";
import { fileNameOf } from "@desk/platform/desktopFiles";

export type Source =
  | { kind: "drawers"; id: string }
  | { kind: "vault"; id: string }
  | { kind: "file"; path: string }
  | { kind: "app"; id: string; name: string };

/** A file Reader couldn't get; the message is for the user. */
export class OpenError extends Error {}

export const READER_LIBRARY = { folderName: "Drawers", extensions: [".pdf"] };

/** The document an address names, or null for the start screen. */
export function sourceFromSearch(search: string): Source | null {
  const params = new URLSearchParams(search);
  const drawers = params.get("drawersFile");
  if (drawers) return { kind: "drawers", id: drawers };
  const vault = params.get("vaultFile");
  if (vault) return { kind: "vault", id: vault };
  const path = params.get("file");
  if (path) return { kind: "file", path };
  const app = params.get("appFile");
  if (app && /^[0-9a-f]{32}$/.test(app))
    return { kind: "app", id: app, name: params.get("name") || "Document.pdf" };
  return null;
}

/** The query string that opens `source` ("?vaultFile=…"). */
export function searchFor(source: Source): string {
  const params = new URLSearchParams(
    source.kind === "drawers"
      ? { drawersFile: source.id }
      : source.kind === "vault"
        ? { vaultFile: source.id }
        : source.kind === "app"
          ? { appFile: source.id, name: source.name }
          : { file: source.path },
  );
  return `?${params}`;
}

/** The file a source names. Vault files need the vault unlocked. */
export async function readSource(source: Source): Promise<File> {
  switch (source.kind) {
    case "drawers": {
      const file = await readDrawersFile(source.id);
      if (!file) throw new OpenError("Couldn't find this file in Drawers.");
      return file;
    }
    case "vault": {
      const lib = sessionLibrary(READER_LIBRARY);
      if (!lib) throw new OpenError("Open your vault to read this file.");
      const opened = await lib.open(source.id).catch((e) => {
        console.error("Couldn't read the vault file:", e);
        return null;
      });
      if (!opened)
        throw new OpenError(
          "Couldn't read this file from your vault. It may have been moved or deleted, or you're offline and it was never opened on this device.",
        );
      return new File([opened.data], opened.doc.name, {
        type: "application/pdf",
      });
    }
    case "app": {
      // The Android app's server, on this page's own origin
      const res = await fetch(`/opened/${source.id}`).catch(() => null);
      if (!res?.ok)
        throw new OpenError(
          `“${source.name}” isn't available any more. Open it with Desk again from the app it's in.`,
        );
      return new File([await res.blob()], source.name, {
        type: "application/pdf",
      });
    }
    case "file": {
      const { readFileBytes } = await import("@desk/platform/desktopFiles");
      const bytes = await readFileBytes(source.path).catch(() => {
        throw new OpenError(`Couldn't read “${fileNameOf(source.path)}”.`);
      });
      return new File([bytes as BlobPart], fileNameOf(source.path), {
        type: "application/pdf",
      });
    }
  }
}

/** The PDFs in the vault, newest first; null while it's locked. */
export async function vaultPdfs(): Promise<VaultDoc[] | null> {
  const lib = sessionLibrary(READER_LIBRARY);
  if (!lib) return null;
  return lib.list();
}
