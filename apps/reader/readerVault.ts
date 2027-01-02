// PDFs and the vault: reading the ones in it, and keeping a PDF from this
// device in step with a copy in it.
//
// "Save to vault" uploads the PDF on screen into the vault's Reader folder.
// When the PDF came from a place Reader can open again (a file on disk in the
// desktop app, a file Drawers keeps in this browser), the two stay linked:
// each time it's opened, a change on this device goes up, and a newer vault
// copy (replaced on another device) is shown, and written back to disk in the
// desktop app. When both changed, nothing is overwritten: the reader picks one.
//
// A PDF picked with Open or dropped can't be read again later, so saving it
// is a one-off copy, and Reader switches to that vault copy.
import {
  sessionLibrary,
  type ZkLibrary,
  type VaultDoc,
} from "@desk/zk/zkLibrary";
import type { Source } from "./openSource";

/** Where Reader saves PDFs in the vault, and the files it lists. */
export const READER_LIBRARY = { folderName: "Reader", extensions: [".pdf"] };

const LINKS_KEY = "desk-reader-vault-links";
/** Drawers' own links (apps/drawers/drawersSync.ts), read only. */
const DRAWERS_LINKS_KEY = "drawers-vault-links";

/** What ties a PDF on this device to its vault copy, as of the last sync. */
export interface VaultLink {
  /** The vault document's stable id (kept across saves). */
  docId: string;
  /** SHA-256 of the PDF both sides had at the last sync. */
  hash: string;
  /** The vault copy's modified time at the last sync. */
  vaultUpdatedAt: number;
  syncedAt: number;
}

/** The key a source is linked under; null for one Reader can't reopen. */
export function linkKey(source: Source | null): string | null {
  if (!source) return null;
  if (source.kind === "file") return `file:${source.path}`;
  if (source.kind === "drawers") return `drawers:${source.id}`;
  return null;
}

export function readLinks(
  storage: Storage = localStorage,
): Record<string, VaultLink> {
  try {
    const links = JSON.parse(storage.getItem(LINKS_KEY) || "{}");
    return links && typeof links === "object" ? links : {};
  } catch {
    return {};
  }
}

export function writeLink(
  key: string,
  link: VaultLink | null,
  storage: Storage = localStorage,
): void {
  const links = readLinks(storage);
  if (link) links[key] = link;
  else delete links[key];
  try {
    storage.setItem(LINKS_KEY, JSON.stringify(links));
  } catch {
    // Storage full or blocked: the file just isn't linked next time
  }
}

/** The vault file Drawers already syncs this Drawers file to, if any. */
export function drawersVaultId(
  drawersId: string,
  storage: Storage = localStorage,
): string | null {
  try {
    const links = JSON.parse(storage.getItem(DRAWERS_LINKS_KEY) || "{}");
    const id = links?.[drawersId]?.vaultId;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}

/** What a linked PDF needs when it's opened. */
export type SyncAction =
  /** Same on both sides. */
  | "none"
  /** Changed on this device: upload it. */
  | "push"
  /** Replaced in the vault: show (and keep) the vault's. */
  | "pull"
  /** Changed on both sides: the reader picks one. */
  | "conflict"
  /** The vault copy was deleted: the link is dropped. */
  | "missing";

export function syncAction(
  link: VaultLink,
  localHash: string,
  vault: Pick<VaultDoc, "updatedAt"> | null,
): SyncAction {
  if (!vault) return "missing";
  const localChanged = localHash !== link.hash;
  const vaultChanged = vault.updatedAt !== link.vaultUpdatedAt;
  if (localChanged && vaultChanged) return "conflict";
  if (localChanged) return "push";
  if (vaultChanged) return "pull";
  return "none";
}

/** SHA-256 of a file, in hex. */
export async function hashOf(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await blob.arrayBuffer(),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** A new id for a PDF going in the vault. */
export function newDocId(): string {
  return `pdf_${crypto.randomUUID()}`;
}

// ---------- the vault ----------

let library = (): ZkLibrary | null => sessionLibrary(READER_LIBRARY);

/** Tests: the library to use instead of the shared session's. */
export function setLibraryForTests(make: () => ZkLibrary | null): void {
  library = make;
}

/** The PDFs in the vault, newest first; null while it's locked. */
export async function vaultPdfs(): Promise<VaultDoc[] | null> {
  const lib = library();
  if (!lib) return null;
  return lib.list();
}

/** The vault's entry for a document, by its stable id; null when gone. */
export async function vaultDoc(docId: string): Promise<VaultDoc | null> {
  const docs = await vaultPdfs();
  return docs?.find((d) => d.docId === docId) ?? null;
}

/** Uploads a PDF (new, or over the document with this id). */
export async function saveToVault(
  docId: string,
  file: File,
): Promise<VaultDoc> {
  const lib = library();
  if (!lib) throw new Error("Open your vault first.");
  return lib.save({
    docId,
    name: file.name,
    data: new Blob([file], { type: "application/pdf" }),
  });
}

/** A vault PDF's contents. */
export async function readVaultPdf(fileId: string): Promise<File | null> {
  const lib = library();
  const opened = await lib?.open(fileId).catch(() => null);
  if (!opened) return null;
  return new File([opened.data], opened.doc.name, { type: "application/pdf" });
}
