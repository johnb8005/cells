// Live editing for Letter: while the open document is a vault document and
// the vault is unlocked and online, changes go to everyone else who has it
// open (people it's shared with, or your other devices) as they're made,
// and theirs come in the same way. The vault file is still saved as before;
// it's what someone opening the document later starts from.
//
// Blocks are named when the document is first opened live, and those names
// aren't in the saved Word file. So someone joining asks the others for the
// document as it is now (with its names) and the number of the last op it
// includes, then applies the ops after that. Whoever finds nobody there
// starts from their own copy.
import { openDocChannel, type DocChannel, type OpMeta } from "@desk/zk/zkLive";
import { onSharesChanged, profileName } from "@desk/zk/zkShares";
import { zkSession } from "@desk/zk/zkSession";
import { LivePresence } from "@desk/zk/livePresence";
import type { EditorApi } from "../DocumentEditor";
import { documentStore } from "../documentStore";
import { letterSync, liveHooks } from "../vault";
import {
  LetterLiveSync,
  stateOf,
  type DocState,
  type LetterOp,
  type MetaKey,
} from "./letterLive";
import { pointOf, readBlocks, writeBlocks, type BlockPoint } from "./dom";

/** Where someone's caret is. */
export type LetterWhere = BlockPoint;

export type LetterSignal =
  /** Who I am and where my caret is (hello: answer with yours). */
  | { k: "at"; name: string; at: BlockPoint | null; hello?: boolean }
  /** Just joined: send me the document as it is. */
  | { k: "want" }
  /** The document as of op `seq`, in `of` parts (it can be large). */
  | { k: "state"; seq: number; part: number; of: number; data: string };

export const presence = new LivePresence<LetterWhere>();

/** Signals stay well under the server's 1 MB a message. */
const PART = 512 * 1024;
/** How long to wait for the others before asking again. */
const WANT_WAIT = 2000;
/** Local changes go out this long after the last keystroke. */
const SEND_DELAY = 120;

function readMeta(): DocState["meta"] {
  const doc = documentStore.getDocument();
  return {
    title: JSON.stringify(doc.title),
    headerFooter: JSON.stringify(doc.headerFooter ?? null),
    pageSetup: JSON.stringify(doc.pageSetup ?? null),
  };
}

function applyMeta(meta: DocState["meta"]) {
  const now = readMeta();
  const parse = (key: MetaKey) => JSON.parse(meta[key] ?? "null");
  if (meta.title !== undefined && meta.title !== now.title)
    documentStore.setTitle(parse("title") ?? "");
  if (meta.headerFooter !== undefined && meta.headerFooter !== now.headerFooter)
    documentStore.setHeaderFooter(parse("headerFooter") ?? undefined);
  if (meta.pageSetup !== undefined && meta.pageSetup !== now.pageSetup)
    documentStore.setPageSetup(parse("pageSetup") ?? undefined);
}

class LetterLive {
  private editor: EditorApi | null = null;
  private observer: MutationObserver | null = null;
  private docId: string | null = null;
  private doc: DocChannel<LetterOp, LetterSignal> | null = null;
  /** Null until this browser has the document everyone else has. */
  private sync: LetterLiveSync | null = null;
  /** Ops that came before that, with their numbers. */
  private early: { op: LetterOp; meta: OpMeta }[] = [];
  /** The last op number applied. */
  private seq = 0;
  private parts = new Map<string, string[]>();
  private wantTimer: ReturnType<typeof setTimeout> | null = null;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private signalTimer: ReturnType<typeof setTimeout> | null = null;
  private renderDue = false;
  private generation = 0;
  private name = "";
  private started = false;

  /** Follow the open document from now on (once the editor is up). */
  start(editor: EditorApi): void {
    this.editor = editor;
    if (this.started) return;
    this.started = true;
    liveHooks.isLive = () => this.isLive();
    letterSync.subscribe(() => this.reconcile());
    zkSession.subscribe(() => this.reconcile());
    onSharesChanged(() => this.restart());
    documentStore.subscribe(() => this.changedSoon());
    document.addEventListener("selectionchange", () => this.announceSoon());
    this.observe();
    this.reconcile();
  }

  private observe() {
    const root = this.editor?.root();
    if (!root) return;
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => this.changedSoon());
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });
  }

  isLive(): boolean {
    return this.doc?.channel.status === "live" && !!this.sync;
  }

  restart(): void {
    this.stop();
    this.reconcile();
  }

  private wanted(): { fileId: string; docId: string } | null {
    const state = letterSync.getState();
    const zk = zkSession.getState();
    if (zk.status !== "unlocked" || zk.offline) return null;
    if (!state.fileId || state.status === "local") return null;
    return { fileId: state.fileId, docId: state.docId };
  }

  private reconcile(): void {
    const doc = this.wanted();
    if ((doc?.docId ?? null) === this.docId) return;
    this.stop();
    if (doc) void this.open(doc);
  }

  private stop(): void {
    this.generation++;
    this.doc?.channel.close();
    this.doc = null;
    this.unsync();
    this.seq = 0;
    this.docId = null;
    presence.setStatus(null);
  }

  private unsync() {
    this.sync = null;
    this.early = [];
    this.parts.clear();
    if (this.wantTimer) clearTimeout(this.wantTimer);
    this.wantTimer = null;
  }

  private async open(target: { fileId: string; docId: string }) {
    const generation = ++this.generation;
    this.docId = target.docId;
    const userKey = zkSession.getUserKey();
    if (userKey)
      this.name =
        (await profileName(userKey).catch(() => "")) || this.name || "Someone";
    const current = () => generation === this.generation;
    const doc = await openDocChannel<LetterOp, LetterSignal>("letter", target, {
      onOp: (op, meta) => current() && this.receive(op, meta),
      onSignal: (signal, { from }) => current() && this.signal(signal, from),
      onPeers: (peers) => {
        if (!current()) return;
        const arrived = peers.some(
          (p) => !presence.get().some((c) => c.peer === p.peer),
        );
        presence.setPeers(peers);
        if (arrived) this.announce(undefined, true);
      },
      onStatus: (status) => {
        if (!current()) return;
        presence.setStatus(status);
        if (status === "live" && !this.sync) this.join();
      },
      onGap: () => {
        // Missed changes: ask the others for the document again
        if (!current()) return;
        this.unsync();
        this.join();
      },
    }).catch((e) => {
      console.warn("Live editing unavailable:", e);
      return null;
    });
    if (!current()) {
      doc?.channel.close();
      return;
    }
    if (!doc) return;
    this.doc = doc;
    presence.setStatus(doc.channel.status, doc.scope);
    if (doc.channel.status === "live" && !this.sync) this.join();
  }

  // ---- Joining ----

  private join() {
    const channel = this.doc?.channel;
    if (!channel || channel.status !== "live" || this.sync) return;
    if (!channel.peers.length) return this.begin();
    channel.signal({ k: "want" });
    if (this.wantTimer) clearTimeout(this.wantTimer);
    this.wantTimer = setTimeout(() => {
      this.wantTimer = null;
      if (this.sync || !this.doc) return;
      // Nobody had it (everyone's joining at once): the first one starts
      const self = this.doc.channel.self ?? "";
      const others = this.doc.channel.peers.map((p) => p.peer);
      if (others.every((p) => self < p)) this.begin();
      else this.join();
    }, WANT_WAIT);
  }

  /** Nobody else has it open: start from this copy. */
  private begin() {
    const root = this.editor?.root();
    if (!root) return;
    this.adopt(stateOf(readBlocks(root), readMeta()), this.seq, false);
  }

  private adopt(state: DocState, seq: number, show: boolean) {
    if (this.wantTimer) clearTimeout(this.wantTimer);
    this.wantTimer = null;
    const doc = this.doc;
    this.sync = new LetterLiveSync(
      state,
      { send: (op) => this.doc?.channel.send(op) ?? "" },
      () => doc?.role !== "viewer",
    );
    this.seq = seq;
    const early = this.early.filter((e) => e.meta.seq > seq);
    this.early = [];
    for (const { op, meta } of early) {
      this.seq = meta.seq;
      this.sync.receive(op, meta);
    }
    if (show || early.length) this.render();
    this.announce(undefined, true);
  }

  // ---- Ops ----

  private receive(op: LetterOp, meta: OpMeta) {
    if (!this.sync) {
      this.early.push({ op, meta });
      return;
    }
    this.seq = Math.max(this.seq, meta.seq);
    // What's typed and not sent yet goes first, so it counts as ours
    if (!meta.mine) this.sendNow();
    if (this.sync.receive(op, meta)) this.renderSoon();
  }

  private renderSoon() {
    if (this.renderDue) return;
    this.renderDue = true;
    // Ops that arrive together are shown together
    queueMicrotask(() => {
      this.renderDue = false;
      this.render();
    });
  }

  private render() {
    const sync = this.sync;
    const editor = this.editor;
    if (!sync || !editor) return;
    editor.remoteChange((root) => writeBlocks(root, sync.blocks()));
    applyMeta(sync.meta());
    this.announceSoon();
  }

  private changedSoon() {
    if (!this.sync || this.sendTimer) return;
    this.sendTimer = setTimeout(() => this.sendNow(), SEND_DELAY);
  }

  private sendNow() {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
    const root = this.editor?.root();
    if (!this.sync || !root || !root.isConnected) return;
    this.sync.localChanged(readBlocks(root), readMeta());
  }

  // ---- Signals ----

  private signal(signal: LetterSignal, from: string) {
    const channel = this.doc?.channel;
    if (!channel) return;
    switch (signal.k) {
      case "at":
        presence.update(from, signal.name, signal.at);
        if (signal.hello) this.announce(from);
        return;
      case "want": {
        if (!this.sync) return;
        this.sendNow();
        const data = JSON.stringify(this.sync.snapshot());
        const of = Math.max(1, Math.ceil(data.length / PART));
        for (let part = 0; part < of; part++)
          channel.signal(
            {
              k: "state",
              seq: this.seq,
              part,
              of,
              data: data.slice(part * PART, (part + 1) * PART),
            },
            from,
          );
        return;
      }
      case "state": {
        if (this.sync) return;
        const key = `${from}:${signal.seq}`;
        const parts = this.parts.get(key) ?? new Array<string>(signal.of);
        parts[signal.part] = signal.data;
        this.parts.set(key, parts);
        if (parts.filter((p) => p !== undefined).length < signal.of) return;
        this.parts.clear();
        this.adopt(JSON.parse(parts.join("")) as DocState, signal.seq, true);
        return;
      }
    }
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
    const root = this.editor?.root();
    if (!doc || doc.channel.status !== "live" || !root) return;
    const sel = document.getSelection();
    const at =
      sel?.focusNode && root.contains(sel.focusNode)
        ? pointOf(root, sel.focusNode, sel.focusOffset)
        : null;
    doc.channel.signal(
      { k: "at", name: this.name, at, ...(hello ? { hello: true } : {}) },
      to,
    );
  }
}

export const letterLive = new LetterLive();
