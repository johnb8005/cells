// Messages on ZK Store: each conversation is a .chat file in the vault of
// whoever started it, shared by link with everyone in it ("Can edit").
//
// - Delivery is live: every open conversation has the share's live channel
//   open, and a message goes out on it as an op the moment it's sent. The
//   server relays ciphertext under an opaque channel id.
// - The file is the history: the sender also saves the conversation, on top
//   of the newest version (a save made on an older one is refused, so we
//   read theirs, merge and save again). Nobody's message is lost to a race.
// - Read state is a marker per person (the time of the newest message they
//   saw), sent live and saved with the file the same way. Delivery is a
//   marker too (the newest message their Desk received), sent live as it
//   arrives and saved with the next save: together they make the ticks.
//
// There is no local-only mode: Messages needs the vault unlocked and online.
import { disableLink, loadTree } from "@nexys/zk-store";
import { publicAppUrl } from "@desk/platform/shareLink";
import {
  CONFLICT_MESSAGE,
  REOPEN_MESSAGE,
  docShare,
  onSharesChanged,
  parseSharedFileId,
  profileName,
  shareDoc,
  stopSharing,
} from "@desk/zk/zkShares";
import {
  VAULT_OFFLINE_MESSAGE,
  sessionLibrary,
  type LibraryOptions,
} from "@desk/zk/zkLibrary";
import {
  openDocChannel,
  type DocChannel,
  type LiveStatus,
} from "@desk/zk/zkLive";
import { zkSession } from "@desk/zk/zkSession";
import {
  myIdentity,
  verifySignature,
  type DeskIdentity,
} from "@desk/people/identity";
import {
  CHAT_EXTENSION,
  CHAT_MIME,
  applyOp,
  chatFileName,
  chatTitle,
  emptyChat,
  lastMessage,
  mergeChats,
  newestFromOthers,
  newMessage,
  parseChat,
  serializeChat,
  signedText,
  type Chat,
  type ChatMessage,
  type ChatOp,
  type ChatSignal,
} from "./chat";

export const MESSAGES_LIBRARY: LibraryOptions = {
  folderName: "Messages",
  extensions: [CHAT_EXTENSION],
};

/** A message someone else just sent, live. */
export interface IncomingMessage {
  fileId: string;
  conversation: string;
  /** The message's id and time. */
  id: string;
  at: number;
  name: string;
  text: string;
}

export interface Conversation {
  fileId: string;
  docId: string;
  /** The file's name, with .chat. */
  fileName: string;
  title: string;
  /** Started by someone else: their name. */
  startedBy: string | null;
  /** This vault's id in the conversation: "owner" or its member id. */
  me: string;
  chat: Chat;
  /** Can only read (joined through a "Can view" link). */
  readOnly: boolean;
  live: LiveStatus | null;
  /** Who's typing right now, by their id. */
  typing: Record<string, string>;
  /** Sent messages not saved yet (still delivered live). */
  unsaved: number;
  /**
   * Your messages that haven't reached the server yet (neither relayed
   * live nor saved), by id: they show a clock.
   */
  pending: Record<string, true>;
  /** Set when saving keeps failing. */
  error: string | null;
  /**
   * Messages whose signature checks out against the Desk key they carry, by
   * id. Only these are matched to a contact.
   */
  verified: Record<string, boolean>;
}

export interface MessagesState {
  status: "locked" | "loading" | "ready" | "error";
  conversations: Conversation[];
  myName: string;
  /** This vault's Desk key (public half), once it's loaded. */
  myKey: string | null;
  error: string | null;
}

const TYPING_MS = 5000;
/** Where a page says its list of conversations changed. */
const LIST_CHANNEL = "desk-messages-list";
const READ_SAVE_DELAY = 1500;

/**
 * The Messages page others open links on: this site's in a browser, the
 * public site from the Android and desktop apps (their own address means
 * nothing on someone else's phone).
 */
export const messagesAppUrl = () => publicAppUrl("messages");

const sortByActivity = (list: Conversation[]) =>
  [...list].sort(
    (a, b) => (lastMessage(b.chat)?.at ?? 0) - (lastMessage(a.chat)?.at ?? 0),
  );

export class MessagesStore {
  private state: MessagesState = {
    status: "locked",
    conversations: [],
    myName: "",
    myKey: null,
    error: null,
  };
  private identity: DeskIdentity | null = null;
  private listeners = new Set<() => void>();
  private channels = new Map<string, DocChannel<ChatOp, ChatSignal>>();
  /** Bumped on every reload, so an older one finishing late is ignored. */
  private loads = 0;
  /** Bumped when the vault locks: channels opened before then go quiet. */
  private epoch = 0;
  private cachedLibrary: ReturnType<typeof sessionLibrary> = null;
  private saving = new Map<string, Promise<void>>();
  private saveAgain = new Set<string>();
  private readTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private started = false;
  private incoming = new Set<(message: IncomingMessage) => void>();
  private vaultId: string | null = null;

  getState = (): MessagesState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<MessagesState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private update(fileId: string, change: (c: Conversation) => Conversation) {
    let chatChanged = false;
    const conversations = this.state.conversations.map((c) => {
      if (c.fileId !== fileId) return c;
      const next = change(c);
      if (next.chat !== c.chat) chatChanged = true;
      return next;
    });
    this.set({ conversations: sortByActivity(conversations) });
    if (chatChanged) void this.verify(fileId);
  }

  /** Check the signatures of messages not checked yet. */
  private async verify(fileId: string): Promise<void> {
    const c = this.get(fileId);
    if (!c) return;
    const chatId = c.chat.id ?? "";
    const todo = c.chat.messages.filter(
      (m): m is ChatMessage & { key: string; sig: string } =>
        !!m.key && !!m.sig && !(m.id in c.verified),
    );
    if (!todo.length) return;
    const results = await Promise.all(
      todo.map((m) => verifySignature(m.key, m.sig, signedText(chatId, m))),
    );
    const found: Record<string, boolean> = {};
    todo.forEach((m, i) => (found[m.id] = results[i]!));
    const conversations = this.state.conversations.map((x) =>
      x.fileId === fileId ? { ...x, verified: { ...x.verified, ...found } } : x,
    );
    this.set({ conversations });
  }

  /** Called for each message someone else sends, as it arrives live. */
  onIncoming(listener: (message: IncomingMessage) => void): () => void {
    this.incoming.add(listener);
    return () => this.incoming.delete(listener);
  }

  get(fileId: string): Conversation | undefined {
    return this.state.conversations.find((c) => c.fileId === fileId);
  }

  /** Follow the vault from now on: load once it's unlocked, drop on lock. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const stopSession = zkSession.subscribe(() => this.reconcile());
    const stopShares = onSharesChanged(() => void this.reload());
    // Another Desk page in this browser joined, started or left one (the
    // shell watches for messages with its own copy of the list)
    const others =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(LIST_CHANNEL);
    if (others) others.onmessage = () => void this.reload();
    this.listChannel = others;
    // Back online: save what couldn't be saved
    const online = () => setTimeout(() => this.saveWaiting(), 1000);
    if (typeof window !== "undefined")
      window.addEventListener("online", online);
    this.unfollow = () => {
      stopSession();
      stopShares();
      if (typeof window !== "undefined")
        window.removeEventListener("online", online);
      others?.close();
      this.listChannel = null;
    };
    this.reconcile();
  }

  /** Stop following the vault and close every live channel. */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.unfollow?.();
    this.unfollow = null;
    this.clear();
  }

  private unfollow: (() => void) | null = null;
  private listChannel: BroadcastChannel | null = null;

  private reconcile() {
    const zk = zkSession.getState();
    const ready = zk.status === "unlocked" && !zk.offline && !!zk.vaultId;
    if (!ready) {
      if (zk.status !== "busy" && this.state.status !== "locked") this.clear();
      return;
    }
    if (zk.vaultId === this.vaultId) {
      this.saveWaiting();
      return;
    }
    this.vaultId = zk.vaultId;
    void this.reload();
  }

  /** Save the conversations that couldn't be saved while offline. */
  private saveWaiting() {
    for (const c of this.state.conversations)
      if (c.error === OFFLINE_MESSAGE) void this.save(c.fileId).catch(() => {});
  }

  private clear() {
    this.epoch++;
    this.loads++;
    this.vaultId = null;
    this.cachedLibrary = null;
    this.identity = null;
    this.closeChannels();
    this.set({
      status: "locked",
      conversations: [],
      myKey: null,
      error: null,
    });
  }

  private closeChannels() {
    this.channels.forEach((c) => c.channel.close());
    this.channels.clear();
  }

  private library() {
    // One that went offline stays so: start again from the session
    if (this.cachedLibrary?.isOffline()) this.cachedLibrary = null;
    this.cachedLibrary ??= sessionLibrary(MESSAGES_LIBRARY);
    const library = this.cachedLibrary;
    if (!library || library.isOffline())
      throw new Error("Connect to your vault to use Messages.");
    return library;
  }

  /** Read every conversation again, and (re)open their live channels. */
  async reload(): Promise<void> {
    const userKey = zkSession.getUserKey();
    if (!userKey || !zkSession.getVault()) return;
    const load = ++this.loads;
    if (this.state.status !== "ready") this.set({ status: "loading" });
    try {
      const library = this.library();
      const [docs, tree, myName, identity] = await Promise.all([
        library.list(),
        loadTree(userKey),
        profileName(userKey).catch(() => ""),
        myIdentity(),
      ]);
      this.identity = identity;
      const conversations = await Promise.all(
        docs.map(async (doc): Promise<Conversation | null> => {
          const opened = await library.open(doc.id).catch(() => null);
          if (!opened) return null;
          let chat = emptyChat();
          try {
            chat = parseChat(new TextDecoder().decode(opened.data));
          } catch {
            // Not a conversation we can read: show it empty
          }
          const shared = parseSharedFileId(doc.id);
          const me = shared
            ? (tree.sharedWithMe?.[shared.shareId]?.memberId ?? "member")
            : "owner";
          const previous = this.get(doc.id);
          return {
            fileId: doc.id,
            docId: doc.docId,
            fileName: doc.name,
            title: chatTitle(doc.name),
            startedBy: doc.sharedBy ?? null,
            me,
            // Keep anything that arrived live meanwhile
            chat: previous ? mergeChats(chat, previous.chat) : chat,
            readOnly: !!doc.readOnly,
            live: previous?.live ?? null,
            typing: previous?.typing ?? {},
            unsaved: previous?.unsaved ?? 0,
            pending: previous?.pending ?? {},
            error: null,
            verified: previous?.verified ?? {},
          };
        }),
      );
      if (load !== this.loads) return;
      const list = conversations.filter((c): c is Conversation => !!c);
      const before = this.state.conversations.map((c) => c.fileId).sort();
      const after = list.map((c) => c.fileId).sort();
      if (before.join("\n") !== after.join("\n"))
        this.listChannel?.postMessage("changed");
      this.set({
        status: "ready",
        conversations: sortByActivity(list),
        myName: myName || this.state.myName,
        myKey: identity?.publicKey ?? null,
        error: null,
      });
      this.syncChannels();
      for (const c of list) void this.verify(c.fileId);
    } catch (e) {
      if (load !== this.loads) return;
      this.set({
        status: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  private syncChannels() {
    const wanted = new Set(this.state.conversations.map((c) => c.fileId));
    for (const [fileId, doc] of this.channels)
      if (!wanted.has(fileId)) {
        doc.channel.close();
        this.channels.delete(fileId);
      }
    for (const c of this.state.conversations)
      if (!this.channels.has(c.fileId)) {
        // Taken now, so a second reload doesn't open it twice
        this.channels.set(c.fileId, PENDING);
        void this.openChannel(c, this.epoch);
      }
  }

  private async openChannel(c: Conversation, epoch: number) {
    const fileId = c.fileId;
    const doc = await openDocChannel<ChatOp, ChatSignal>(
      "messages",
      { fileId, docId: c.docId },
      {
        onOp: (op) => {
          if (epoch !== this.epoch) return;
          const current = this.get(fileId);
          if (!current) return;
          // Your own message back from the server: it's sent
          if (op.t === "msg" && current.pending[op.message.id])
            this.update(fileId, (x) => ({
              ...x,
              pending: without(x.pending, op.message.id),
            }));
          const chat = applyOp(current.chat, op);
          if (chat === current.chat) return;
          // A message from someone typing ends their "typing…"
          const typing =
            op.t === "msg" && current.typing[op.message.by]
              ? without(current.typing, op.message.by)
              : current.typing;
          this.update(fileId, (x) => ({ ...x, chat, typing }));
          if (op.t === "msg" && op.message.by !== current.me) {
            this.markDelivered(fileId);
            const message: IncomingMessage = {
              fileId,
              conversation: current.chat.direct
                ? op.message.name
                : current.title,
              id: op.message.id,
              at: op.message.at,
              name: op.message.name,
              text: op.message.text,
            };
            this.incoming.forEach((l) => l(message));
          }
        },
        onSignal: (signal) => {
          if (epoch !== this.epoch) return;
          this.setTyping(fileId, signal);
        },
        onStatus: (live) => {
          if (epoch !== this.epoch) return;
          this.update(fileId, (x) => ({ ...x, live }));
          // Connected again: save what waited for the network
          if (live === "live") this.saveWaiting();
        },
        onGap: () => {
          // Missed messages the server no longer keeps: read the file
          if (epoch === this.epoch) void this.refreshOne(fileId);
        },
      },
    ).catch((e) => {
      console.warn("Live messages unavailable:", e);
      return null;
    });
    if (
      epoch !== this.epoch ||
      !this.get(fileId) ||
      this.channels.get(fileId) !== PENDING
    ) {
      doc?.channel.close();
      return;
    }
    if (!doc) {
      this.channels.delete(fileId);
      return;
    }
    this.channels.set(fileId, doc);
    this.update(fileId, (x) => ({ ...x, live: doc.channel.status }));
    // What came in with the file has reached this Desk
    this.markDelivered(fileId);
  }

  private setTyping(fileId: string, signal: ChatSignal) {
    const key = `${fileId}\n${signal.by}`;
    clearTimeout(this.typingTimers.get(key));
    this.update(fileId, (x) => ({
      ...x,
      typing: signal.typing
        ? { ...x.typing, [signal.by]: signal.name || "Someone" }
        : without(x.typing, signal.by),
    }));
    if (signal.typing)
      this.typingTimers.set(
        key,
        setTimeout(
          () =>
            this.update(fileId, (x) => ({
              ...x,
              typing: without(x.typing, signal.by),
            })),
          TYPING_MS,
        ),
      );
  }

  /** Read one conversation's file again and merge it in. */
  private async refreshOne(fileId: string) {
    const opened = await Promise.resolve()
      .then(() => this.library().open(fileId))
      .catch(() => null);
    if (!opened) return;
    const saved = parseChat(new TextDecoder().decode(opened.data));
    this.update(fileId, (x) => ({ ...x, chat: mergeChats(x.chat, saved) }));
    this.markDelivered(fileId);
  }

  /**
   * Tell the others their messages reached this Desk (their second tick).
   * Sent live only: it's saved with the next save, and reading it says more.
   */
  private markDelivered(fileId: string): void {
    const c = this.get(fileId);
    const channel = this.channels.get(fileId);
    if (!c || c.readOnly || !channel || channel === PENDING) return;
    const newest = newestFromOthers(c.chat, c.me);
    if (!newest) return;
    const had = Math.max(
      c.chat.got?.[c.me]?.at ?? 0,
      c.chat.read[c.me]?.at ?? 0,
    );
    if (had >= newest.at) return;
    const marker = { name: this.state.myName || "Someone", at: newest.at };
    this.update(fileId, (x) => ({
      ...x,
      chat: applyOp(x.chat, { t: "got", by: x.me, marker }),
    }));
    channel.channel.send({ t: "got", by: c.me, marker });
  }

  // ---- Sending ----

  async send(fileId: string, text: string): Promise<void> {
    let c = this.get(fileId);
    const body = text.trim();
    if (!c || !body || c.readOnly) return;
    let message = newMessage(c.me, this.state.myName || "Me", body);
    // Signed with your Desk key, so the others can tell it's you
    const identity = this.identity;
    if (identity) {
      const keyed = { ...message, key: identity.publicKey };
      try {
        const sig = await identity.sign(signedText(c.chat.id ?? "", keyed));
        message = { ...keyed, sig };
      } catch (e) {
        console.warn("Couldn't sign the message:", e);
      }
      c = this.get(fileId);
      if (!c) return;
    }
    this.update(fileId, (x) => ({
      ...x,
      chat: applyOp(
        applyOp(x.chat, { t: "msg", message }),
        // Sending means you've read everything before it
        { t: "read", by: x.me, marker: { name: message.name, at: message.at } },
      ),
      unsaved: x.unsaved + 1,
      pending: { ...x.pending, [message.id]: true },
    }));
    const channel = this.channels.get(fileId)?.channel;
    channel?.send({ t: "msg", message });
    // Your other Desk pages and devices stop counting these as unread
    channel?.send({
      t: "read",
      by: c.me,
      marker: { name: message.name, at: message.at },
    });
    channel?.signal({ typing: false, name: message.name, by: c.me });
    void this.save(fileId);
  }

  /** Tell the others you're typing (call on every keystroke). */
  typing(fileId: string, typing: boolean): void {
    const c = this.get(fileId);
    const channel = this.channels.get(fileId)?.channel;
    if (!c || !channel || c.readOnly) return;
    channel.signal({ typing, name: this.state.myName || "Someone", by: c.me });
  }

  /** Everything in the conversation has been seen. */
  markRead(fileId: string): void {
    const c = this.get(fileId);
    const last = c && lastMessage(c.chat);
    if (!c || !last) return;
    if ((c.chat.read[c.me]?.at ?? 0) >= last.at) return;
    const marker = { name: this.state.myName || "Someone", at: last.at };
    this.update(fileId, (x) => ({
      ...x,
      chat: applyOp(x.chat, { t: "read", by: x.me, marker }),
    }));
    if (c.readOnly) return;
    this.channels.get(fileId)?.channel.send({ t: "read", by: c.me, marker });
    clearTimeout(this.readTimers.get(fileId));
    this.readTimers.set(
      fileId,
      setTimeout(() => void this.save(fileId), READ_SAVE_DELAY),
    );
  }

  /** Save the conversation; one save at a time, the latest copy wins. */
  private save(fileId: string): Promise<void> {
    if (this.saving.has(fileId)) {
      this.saveAgain.add(fileId);
      return this.saving.get(fileId)!;
    }
    const run = (async () => {
      do {
        this.saveAgain.delete(fileId);
        await this.saveOnce(fileId);
      } while (this.saveAgain.has(fileId));
    })().finally(() => this.saving.delete(fileId));
    this.saving.set(fileId, run);
    return run;
  }

  private async saveOnce(fileId: string): Promise<void> {
    let library: ReturnType<MessagesStore["library"]>;
    try {
      library = this.library();
    } catch {
      // The vault isn't reachable right now: saved once it is
      this.update(fileId, (x) => ({ ...x, error: OFFLINE_MESSAGE }));
      return;
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      const c = this.get(fileId);
      if (!c) return;
      const sending = c.unsaved;
      const included = c.chat.messages.map((m) => m.id);
      try {
        const saved = await library.save({
          docId: c.docId,
          name: c.fileName,
          data: new Blob([serializeChat(c.chat)], { type: CHAT_MIME }),
        });
        this.update(fileId, (x) => {
          // Saved: on the server even if the live channel never took them
          let pending = x.pending;
          for (const id of included)
            if (pending[id]) pending = without(pending, id);
          return {
            ...x,
            unsaved: Math.max(0, x.unsaved - sending),
            pending,
            error: null,
          };
        });
        if (saved.id !== fileId) this.renamed(fileId, saved.id);
        return;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (isNetworkError(e)) {
          // Saved again once the network is back (see start())
          this.update(fileId, (x) => ({ ...x, error: OFFLINE_MESSAGE }));
          return;
        }
        if (message !== CONFLICT_MESSAGE && message !== REOPEN_MESSAGE) {
          this.update(fileId, (x) => ({ ...x, error: message }));
          return;
        }
        // Someone saved first: take theirs in, then save on top
        await this.refreshOne(fileId);
      }
    }
    this.update(fileId, (x) => ({
      ...x,
      error: "Couldn't save this conversation. Your messages were still sent.",
    }));
  }

  /** An unshared conversation gets a new file id on every save. */
  private renamed(from: string, to: string) {
    const channel = this.channels.get(from);
    this.channels.delete(from);
    if (channel) this.channels.set(to, channel);
    this.set({
      conversations: this.state.conversations.map((c) =>
        c.fileId === from ? { ...c, fileId: to } : c,
      ),
    });
  }

  // ---- Starting and leaving ----

  /**
   * Start a conversation and share it: returns its file id and the invite
   * link that lets others join it.
   */
  async create(
    title: string,
    myName: string,
    { direct = false }: { direct?: boolean } = {},
  ): Promise<{ fileId: string; link: string | null }> {
    const userKey = zkSession.getUserKey();
    if (!userKey) throw new Error("Connect to your vault to use Messages.");
    const library = this.library();
    const name = chatFileName(title);
    const doc = await library.save({
      docId: `chat_${crypto.randomUUID()}`,
      name,
      data: new Blob([serializeChat(emptyChat(crypto.randomUUID(), direct))], {
        type: CHAT_MIME,
      }),
    });
    // Shared from the start, so it has a live channel and a link
    const share = await shareDoc(
      userKey,
      doc.id,
      "editor",
      messagesAppUrl(),
      myName.trim() || undefined,
    );
    await library.noteVersion(doc.id);
    if (myName.trim()) this.set({ myName: myName.trim() });
    await this.reload();
    return { fileId: doc.id, link: share.url };
  }

  /** The invite link of a conversation this vault started. */
  async inviteLink(fileId: string): Promise<string | null> {
    const userKey = zkSession.getUserKey();
    if (!userKey || parseSharedFileId(fileId)) return null;
    return (await docShare(userKey, fileId, messagesAppUrl()))?.url ?? null;
  }

  // ---- Your profile code ----

  /**
   * The conversation your profile code (hello.ts) points at: a one-to-one
   * conversation you started that nobody has joined yet, or a new one.
   * Returns its file id and its #share: hash.
   */
  profileChat(myName: string): Promise<{ fileId: string; shareHash: string }> {
    // One at a time, so two callers don't each make a conversation
    this.pendingProfile ??= this.findProfileChat(myName).finally(() => {
      this.pendingProfile = null;
    });
    return this.pendingProfile;
  }

  private pendingProfile: Promise<{
    fileId: string;
    shareHash: string;
  }> | null = null;

  private async findProfileChat(
    myName: string,
  ): Promise<{ fileId: string; shareHash: string }> {
    const userKey = zkSession.getUserKey();
    if (!userKey) throw new Error("Connect to your vault to use Messages.");
    if (this.state.status !== "ready") await this.reload();
    const hashOf = (url: string | null) =>
      url ? url.slice(url.indexOf("#")) : null;
    for (const c of this.state.conversations) {
      if (c.me !== "owner" || !c.chat.direct) continue;
      const share = await docShare(userKey, c.fileId, messagesAppUrl()).catch(
        () => null,
      );
      if (!share) continue;
      if (c.chat.messages.length > 0 || share.info.members.length > 0) {
        // Someone's in it: nobody else may join through your code
        if (share.url) await this.closeProfileChat(c.fileId).catch(() => {});
        continue;
      }
      const hash = hashOf(share.url);
      if (hash) return { fileId: c.fileId, shareHash: hash };
    }
    const { fileId, link } = await this.create(myName || "Chat", myName, {
      direct: true,
    });
    const hash = hashOf(link);
    if (!hash) throw new Error("Couldn't make a link for your code.");
    return { fileId, shareHash: hash };
  }

  /**
   * Someone joined through your code: turn its link off, so the
   * conversation stays between the two of you.
   */
  async closeProfileChat(fileId: string): Promise<void> {
    const userKey = zkSession.getUserKey();
    if (!userKey) return;
    const share = await docShare(userKey, fileId, messagesAppUrl());
    if (share?.url) await disableLink(userKey, share.shareId);
  }

  /** Who has joined a conversation you started, by name. */
  async membersOf(fileId: string): Promise<string[]> {
    const userKey = zkSession.getUserKey();
    if (!userKey || parseSharedFileId(fileId)) return [];
    const share = await docShare(userKey, fileId, messagesAppUrl());
    return share?.info.members.map((m) => m.name) ?? [];
  }

  /**
   * Leave a conversation someone else started, or delete one you started
   * (it stops for everyone).
   */
  async leave(fileId: string): Promise<void> {
    const userKey = zkSession.getUserKey();
    if (!userKey) return;
    const library = this.library();
    if (!parseSharedFileId(fileId)) {
      const share = await docShare(userKey, fileId, messagesAppUrl());
      if (share) await stopSharing(userKey, share.shareId);
    }
    this.channels.get(fileId)?.channel.close();
    this.channels.delete(fileId);
    await library.remove(fileId);
    this.set({
      conversations: this.state.conversations.filter(
        (c) => c.fileId !== fileId,
      ),
    });
  }
}

const OFFLINE_MESSAGE =
  "You're offline. Your messages go out as soon as you're back online.";

function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return true;
  if (e instanceof Error && e.message === VAULT_OFFLINE_MESSAGE) return true;
  return e instanceof TypeError && /fetch|network/i.test(e.message);
}

/** A channel being opened. */
const PENDING = {
  channel: { close() {}, send: () => "", signal() {}, status: "connecting" },
} as unknown as DocChannel<ChatOp, ChatSignal>;

function without<T>(record: Record<string, T>, key: string) {
  const next = { ...record };
  delete next[key];
  return next;
}

export const messagesStore = new MessagesStore();
