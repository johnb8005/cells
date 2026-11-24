// Sharing documents between vaults, on ZK Store's share links.
//
// The owner shares one vault file and gets a link (the key stays after the
// #, so it never reaches a server). Whoever opens it signs in to their own
// vault and joins; the share then shows in their app's vault list. Members
// are viewers or editors: an editor's saves go into the owner's vault, under
// the same file and key, so the owner and every member read the same copy.
//
// Every save names the version it started from (the blob's ETag), and the
// server refuses one made on top of a newer version. Nobody's work is
// silently replaced; whoever lost the race reopens and sees the other copy.
//
// A shared file keeps its file id from then on (saves replace its body in
// place), since the share points at that id.
import {
  createShare,
  findShare,
  folderSubtree,
  getOwnedShare,
  joinShare,
  loadTree,
  ownedShareUrl,
  parseShareHash,
  previewLink,
  removeMember,
  resetLink,
  setMemberRole,
  stopSharing as sdkStopSharing,
  updateTree,
  type MemberRole,
  type ShareInfo,
  type ShareManifest,
  type Tree,
} from "@nexys/zk-store";

export type { MemberRole, ShareInfo };

const SHARED_ID = /^shared:([0-9a-f]+):([A-Za-z0-9_-]+)$/;
const SHARED_DOC = /^shared_([0-9a-f]+)_([A-Za-z0-9-]+)$/;

/** The id a file shared with this vault has in an app's list. */
export const sharedFileId = (shareId: string, uuid: string) =>
  `shared:${shareId}:${uuid}`;

/** The document id an app keeps for it: the same on every device. */
export const sharedDocId = (shareId: string, uuid: string) =>
  `shared_${shareId}_${uuid}`;

export function parseSharedFileId(
  id: string,
): { shareId: string; uuid: string } | null {
  const m = SHARED_ID.exec(id);
  return m ? { shareId: m[1]!, uuid: m[2]! } : null;
}

export function parseSharedDocId(
  docId: string,
): { shareId: string; uuid: string } | null {
  const m = SHARED_DOC.exec(docId);
  return m ? { shareId: m[1]!, uuid: m[2]! } : null;
}

/** The owned share covering this file (its own, or a shared folder's). */
export function ownedShareOf(tree: Tree, fileId: string): string | null {
  const file = tree.files[fileId];
  if (!file) return null;
  for (const [id, s] of Object.entries(tree.shares ?? {})) {
    if (s.kind === "file" && s.target === fileId) return id;
    if (
      s.kind === "folder" &&
      file.folder &&
      folderSubtree(tree, s.target).has(file.folder)
    )
      return id;
  }
  return null;
}

/** Last version this browser read or wrote, per file, for safe saves. */
export class VersionStore {
  private key = "desk-vault-versions";
  constructor(private storage: Storage | null) {}

  private all(): Record<string, string> {
    try {
      return JSON.parse(this.storage?.getItem(this.key) || "{}");
    } catch {
      return {};
    }
  }

  get(id: string): string | null {
    return this.all()[id] ?? null;
  }

  set(id: string, etag: string): void {
    try {
      this.storage?.setItem(
        this.key,
        JSON.stringify({ ...this.all(), [id]: etag }),
      );
    } catch {
      // Storage full: the version lasts for this page
    }
  }
}

export const defaultStorage = (): Storage | null =>
  typeof localStorage === "undefined" ? null : localStorage;

export const CONFLICT_MESSAGE =
  "Someone saved a newer version. Reopen it from your vault to see their changes; yours stay in this browser.";
export const REOPEN_MESSAGE =
  "Reopen this document from your vault to keep saving it.";

// ---- Owner side ----

export interface DocShare {
  shareId: string;
  /** Null when the link was turned off. */
  url: string | null;
  info: ShareInfo;
}

/** Puts a page's link around a share link: /cells#share:… */
function linkFor(url: string, appUrl: string): string {
  const hash = url.slice(url.indexOf("#"));
  return `${appUrl}${hash}`;
}

/** The share of this vault file, if it has one. */
export async function docShare(
  userKey: CryptoKey,
  fileId: string,
  appUrl: string,
): Promise<DocShare | null> {
  const tree = await loadTree(userKey);
  const shareId = findShare(tree, "file", fileId);
  if (!shareId) return null;
  const url = await ownedShareUrl(userKey, shareId);
  return {
    shareId,
    url: url && linkFor(url, appUrl),
    info: await getOwnedShare(userKey, tree, shareId),
  };
}

/**
 * Share a vault file: people who open the link and join get `role`.
 * Returns the share and its link, which opens in `appUrl`.
 */
export async function shareDoc(
  userKey: CryptoKey,
  fileId: string,
  role: MemberRole,
  appUrl: string,
  ownerName?: string,
): Promise<DocShare> {
  // The name people who open the link see it came from
  if (ownerName)
    await updateTree(userKey, (t) => {
      t.profile = { name: ownerName };
    });
  await createShare(userKey, "file", fileId, role);
  const share = (await docShare(userKey, fileId, appUrl))!;
  sharesChanged();
  return share;
}

/** A new link giving `role`; the old link stops working, members stay. */
export async function changeLink(
  userKey: CryptoKey,
  shareId: string,
  role: MemberRole,
  appUrl: string,
): Promise<string> {
  return linkFor(await resetLink(userKey, shareId, role), appUrl);
}

// Live editing follows a document into its share once it has one
const shareListeners = new Set<() => void>();

/** Called after this browser shares a document or stops sharing one. */
export function onSharesChanged(listener: () => void): () => void {
  shareListeners.add(listener);
  return () => shareListeners.delete(listener);
}

function sharesChanged() {
  shareListeners.forEach((l) => l());
}

export async function stopSharing(
  userKey: CryptoKey,
  shareId: string,
): Promise<void> {
  await sdkStopSharing(userKey, shareId);
  sharesChanged();
}

export { removeMember, setMemberRole };

// ---- Opening a link ----

export interface LinkPreview {
  shareId: string;
  linkKey: Uint8Array;
  manifest: ShareManifest;
  role: MemberRole;
}

/** What a #share: link holds, before joining. Null for any other hash. */
export async function previewShareLink(
  hash: string,
): Promise<LinkPreview | null> {
  const parsed = parseShareHash(hash);
  if (!parsed) return null;
  const { manifest, linkRole } = await previewLink(
    parsed.shareId,
    parsed.linkKey,
  );
  return { ...parsed, manifest, role: linkRole };
}

/**
 * Join as `name` and return the app's id for the shared file (a folder
 * share returns null: it opens in Drawers).
 */
export async function joinLink(
  userKey: CryptoKey,
  preview: LinkPreview,
  name: string,
): Promise<string | null> {
  await joinShare(userKey, preview.shareId, preview.linkKey, name);
  if (preview.manifest.kind !== "file") return null;
  const uuid = Object.keys(preview.manifest.files)[0];
  return uuid ? sharedFileId(preview.shareId, uuid) : null;
}

/** The name this vault shows to people it shares with. */
export async function profileName(userKey: CryptoKey): Promise<string> {
  return (await loadTree(userKey)).profile?.name ?? "";
}
