// Live editing of an open vault document, on ZK Store's live channels.
//
// A document someone shared (or that this vault shares) uses the share's
// channel, so the owner and every member see each other's changes as they
// happen. Any other vault document uses this vault's own channel, so the
// same document open on two of your devices stays in step too. Either way
// the channel name is derived from the file id and every message is
// encrypted with the share's or the vault's key: the server relays
// ciphertext and can't tell which document is open.
//
// The app decides what an op is (Cells sends changed cells); this module
// only finds the right channel and keeps it open.
import {
  loadTree,
  openLiveChannel,
  shareKeyFor,
  type LiveChannel,
  type LiveOptions,
  type LiveRole,
} from "@nexys/zk-store";
import { zkSession } from "./zkSession";
import { ownedShareOf, parseSharedFileId } from "./zkShares";

export type {
  LiveChannel,
  LivePeer,
  LiveRole,
  LiveStatus,
  OpMeta,
} from "@nexys/zk-store";

export interface DocChannel<Op, Signal> {
  channel: LiveChannel<Op, Signal>;
  /** "share" when others can join, "vault" for this vault's devices only. */
  scope: "share" | "vault";
  /** The role this vault has, as far as the share says. */
  role: LiveRole;
}

/**
 * Opens the live channel for a vault document, for app `app` ("cells",
 * "letter"): `fileId` is its vault file (an own file id, or a
 * "shared:{share}:{file}" id) and `docId` the document id every device
 * keeps for it. Null while the vault is locked or offline, or when the
 * document's share isn't reachable.
 */
export async function openDocChannel<Op, Signal>(
  app: string,
  { fileId, docId }: { fileId: string; docId: string },
  options: Omit<LiveOptions<Op, Signal>, "channel">,
): Promise<DocChannel<Op, Signal> | null> {
  const userKey = zkSession.getUserKey();
  if (!userKey || !zkSession.getVault() || zkSession.getState().offline)
    return null;
  const tree = await loadTree(userKey);
  const shared = parseSharedFileId(fileId);
  const shareId = shared ? shared.shareId : ownedShareOf(tree, fileId);
  const uuid = shared ? shared.uuid : fileId;
  if (shareId) {
    // A shared file keeps its id, which every member knows
    const opts = { ...options, channel: `${app}:${uuid}` };
    const key = await shareKeyFor(userKey, tree, shareId);
    if (!key) return null;
    const role: LiveRole = shared
      ? tree.sharedWithMe?.[shareId]?.role === "editor"
        ? "editor"
        : "viewer"
      : "owner";
    return {
      channel: openLiveChannel<Op, Signal>({ share: shareId, key }, opts),
      scope: "share",
      role,
    };
  }
  // An unshared file gets a new id on every save: use the document's
  return {
    channel: openLiveChannel<Op, Signal>(
      { vault: true, key: userKey },
      { ...options, channel: `${app}:doc:${docId}` },
    ),
    scope: "vault",
    role: "owner",
  };
}
