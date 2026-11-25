// Live editing for Cells: while the open workbook is a vault document and
// the vault is unlocked and online, changes go to everyone else who has it
// open (people it's shared with, or your other devices) as they're made,
// and theirs come in the same way. The vault file is still saved as before;
// it's what someone opening the workbook later starts from.
import { openDocChannel, type DocChannel } from "@desk/zk/zkLive";
import { onSharesChanged, profileName } from "@desk/zk/zkShares";
import { zkSession } from "@desk/zk/zkSession";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { cellsSync, liveHooks, openVaultFile } from "../vault";
import { CellsLiveSync, type CellsOp } from "./cellsLive";
import { presence, type PresenceSignal } from "./presence";

export { presence };

class CellsLive {
  /** The open document's id while it's live (or trying to be). */
  private docId: string | null = null;
  private doc: DocChannel<CellsOp, PresenceSignal> | null = null;
  private sync: CellsLiveSync | null = null;
  /** Bumped on every (re)connect, so a slow open doesn't win over a newer one. */
  private generation = 0;
  private name = "";
  private signalTimer: ReturnType<typeof setTimeout> | null = null;
  private started = false;

  /** Follow the open document from now on. */
  start(): void {
    if (this.started) return;
    this.started = true;
    liveHooks.isLive = () => this.isLive();
    liveHooks.beforeReload = () => this.suspend();
    liveHooks.afterReload = () => this.restart();
    cellsSync.subscribe(() => this.reconcile());
    zkSession.subscribe(() => this.reconcile());
    onSharesChanged(() => this.restart());
    store.subscribe(() => this.sync?.localChanged());
    selection.subscribe(() => this.announceSoon());
    this.reconcile();
  }

  /** Whether changes are flowing right now (saves may then replace others'). */
  isLive(): boolean {
    return this.doc?.channel.status === "live";
  }

  /** Before the workbook is replaced by another copy of the same document. */
  suspend(): void {
    this.sync?.suspend();
  }

  /** After it was replaced: start again from the new copy. */
  restart(): void {
    this.stop();
    this.reconcile();
  }

  private wanted(): { fileId: string; docId: string } | null {
    const state = cellsSync.getState();
    const zk = zkSession.getState();
    if (zk.status !== "unlocked" || zk.offline) return null;
    if (!state.fileId || state.status === "local") return null;
    return { fileId: state.fileId, docId: state.docId };
  }

  private reconcile(): void {
    // Keyed by document: an unshared file's id changes with every save
    const doc = this.wanted();
    if ((doc?.docId ?? null) === this.docId) return;
    this.stop();
    if (doc) void this.open(doc);
  }

  private stop(): void {
    this.generation++;
    this.doc?.channel.close();
    this.doc = null;
    this.sync = null;
    this.docId = null;
    presence.setStatus(null);
  }

  private async open(target: { fileId: string; docId: string }): Promise<void> {
    const generation = ++this.generation;
    this.docId = target.docId;
    const userKey = zkSession.getUserKey();
    // Read every time: sharing a document is when the owner names themselves
    if (userKey)
      this.name =
        (await profileName(userKey).catch(() => "")) || this.name || "Someone";
    const sync = new CellsLiveSync(
      { send: (op) => this.doc?.channel.send(op) ?? "" },
      () => this.doc?.role !== "viewer",
    );
    const doc = await openDocChannel<CellsOp, PresenceSignal>("cells", target, {
      // A channel being replaced may still say something: ignore it
      onOp: (op, meta) => {
        if (generation === this.generation) sync.receive(op, meta);
      },
      onSignal: (signal, { from }) => {
        if (generation !== this.generation) return;
        presence.update(from, signal.name, {
          sheet: signal.sheet,
          range: signal.range,
        });
        if (signal.hello) this.announce(from);
      },
      onPeers: (peers) => {
        if (generation !== this.generation) return;
        const arrived = peers.some(
          (p) => !presence.get().some((c) => c.peer === p.peer),
        );
        presence.setPeers(peers);
        // Say hello to newcomers (and ask them where they are)
        if (arrived) this.announce(undefined, true);
      },
      onStatus: (status) => {
        if (generation === this.generation) presence.setStatus(status);
      },
      onGap: () => {
        // Missed changes the server no longer has: start from the saved file
        const fileId = cellsSync.getState().fileId;
        if (!sync.pending() && fileId)
          void openVaultFile(fileId, store.getWorkbook().id).catch(() => {});
      },
    }).catch((e) => {
      console.warn("Live editing unavailable:", e);
      return null;
    });
    if (generation !== this.generation) {
      doc?.channel.close();
      return;
    }
    if (!doc) return;
    this.doc = doc;
    this.sync = sync;
    presence.setStatus(doc.channel.status, doc.scope);
  }

  private announceSoon() {
    if (!this.doc || this.signalTimer) return;
    this.signalTimer = setTimeout(() => {
      this.signalTimer = null;
      this.announce();
    }, 80);
  }

  private announce(to?: string, hello = false) {
    const doc = this.doc;
    if (!doc || doc.channel.status !== "live") return;
    const range = selection.getEffectiveRange();
    doc.channel.signal(
      {
        name: this.name,
        sheet: store.getActiveSheet().name,
        range,
        ...(hello ? { hello: true } : {}),
      },
      to,
    );
  }
}

export const cellsLive = new CellsLive();
