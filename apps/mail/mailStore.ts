// Mail's state and its vault wiring.
//
// Mail needs the vault, like Calendar and Messages. Everything lives in the
// vault's Mail/ folder, end-to-end encrypted:
//   Mail/Mailbox.json          the index (mailbox.ts), saved a moment after each change
//   Mail/{id}.eml              one raw message each, written once
//   Mail/Mail key {fp}.json    the private half of the sealed-inbox key
//
// New mail comes from two places:
//   - ZK Store's sealed inbox (docs/MAIL_ZK_STORE.md), when the server has it:
//     each envelope is opened here, its .eml saved to the vault, the index
//     saved, and only then is the envelope dropped from the server.
//   - Any other .eml in the vault: what the Postbox Worker writes
//     (inbox/YYYY/MM/{ulid}.eml) or what someone uploads in Drawers.
import { isNetworkError, zkSession } from "@desk/zk/zkSession";
import { VaultDocSync } from "@desk/zk/zkDocSync";
import {
  sessionLibrary,
  type LibraryOptions,
  type VaultDoc,
  type ZkLibrary,
} from "@desk/zk/zkLibrary";
import type { PrivateKey } from "openpgp";
import type { ContactKey } from "@desk/people/contact";
import type { NewPerson } from "@desk/people/directory";
import {
  addMessage,
  emptyMailbox,
  markSpam as markSpamIn,
  mergeMailboxes,
  move as moveIn,
  parseMailbox,
  reindex,
  removeMessages,
  serializeMailbox,
  setFlags as setFlagsIn,
  spamModel,
  type Folder,
  type Mailbox,
  type MailMessage,
} from "./mailbox";
import { MailServer, type MailStatus, type SendResult } from "./mailServer";
import {
  buildEml,
  looksSecure,
  parseEml,
  type OutgoingMail,
  type ParsedMail,
} from "./mime";
import type { DeskKeyPair, Recipient } from "./pgp";
import type { Opened, Security } from "./secureMail";
import {
  exportMailKey,
  fingerprint,
  fromBase64,
  generateMailKey,
  importMailKey,
  MAIL_KEY_ALGORITHM,
  open as openEnvelope,
  type MailKeyPair,
  type StoredMailKey,
} from "./seal";

export const MAILBOX_DOC_ID = "desk-mailbox";
export const MAILBOX_FILE_NAME = "Mailbox.json";
const MAIL_KEY_DOC_PREFIX = "desk-mail-key:";
const RAW_DOC_PREFIX = "mail-";

export const INDEX_LIBRARY: LibraryOptions = {
  folderName: "Mail",
  extensions: [".json"],
};
export const RAW_LIBRARY: LibraryOptions = {
  folderName: "Mail",
  extensions: [".eml"],
};

export type ServerState =
  /** Not asked yet, or the vault is locked. */
  | "unknown"
  /** This ZK Store has no mail endpoints: vault .eml files only. */
  | "none"
  | "ready"
  | "error";

export interface MailState {
  box: Mailbox;
  loading: boolean;
  server: ServerState;
  status: MailStatus | null;
  /** Fingerprint of this vault's mail key, once there is one. */
  keyFingerprint: string | null;
  fetching: boolean;
  lastFetchAt: number | null;
  error: string | null;
}

/** Where Mail's OpenPGP keys come from: your Desk key, and Contacts. */
export interface MailKeys {
  /** Your Desk key pair; null while the vault is locked. */
  identity: () => Promise<DeskKeyPair | null>;
  /** A person's public keys (OpenPGP and Desk) from Contacts. */
  keysFor: (address: string) => ContactKey[];
  /** Whether this address is someone in Contacts. */
  isContact: (address: string) => boolean;
  /** Keep a key on a contact (joins the contact with this email). */
  save: (person: NewPerson) => void;
}

export interface MailStoreOptions {
  library?: (options: LibraryOptions) => ZkLibrary | null;
  server?: MailServer;
  storage?: Storage | null;
  delay?: number;
  keys?: MailKeys;
}

/**
 * How far a signature can be trusted:
 *   verified    signed by a key that Contacts has for the sender
 *   unverified  signed, by a key Contacts doesn't have for them (yet)
 *   bad         the signature doesn't match: changed on the way, or forged
 *   unknown     signed, but there's no key to check it with
 *   none        not signed
 */
export type Trust = "verified" | "unverified" | "bad" | "unknown" | "none";

/** What happened to the key a sender's message carried (Autocrypt). */
export type KeyLearned =
  /** Contacts already has it. */
  | "known"
  /** It was saved on their contact: mail to them is encrypted from now on. */
  | "saved"
  /** Their contact has another OpenPGP key: left for you to decide. */
  | "changed"
  /** They aren't in Contacts: adding them keeps the key. */
  | "stranger"
  | "none";

/** What the index says about a message's OpenPGP. */
function pgpMark(security: Security): MailMessage["pgp"] {
  if (security.encrypted) return "encrypted";
  if (security.signature) return "signed";
  return undefined;
}

async function defaultKeys(): Promise<MailKeys> {
  const [{ myIdentity }, directory] = await Promise.all([
    import("@desk/people/identity"),
    import("@desk/people/directory"),
  ]);
  return {
    identity: async () => (await myIdentity())?.keys ?? null,
    keysFor: (address) => directory.keysFor(address),
    isContact: (address) => !!directory.contactForEmail(address),
    save: (person) => void directory.saveToContacts(person),
  };
}

type Listener = () => void;

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class MailStore {
  private state: MailState = {
    box: emptyMailbox(),
    loading: false,
    server: "unknown",
    status: null,
    keyFingerprint: null,
    fetching: false,
    lastFetchAt: null,
    error: null,
  };
  private listeners = new Set<Listener>();
  private parsed = new Map<string, Promise<Opened | null>>();
  private key: MailKeyPair | null = null;
  private keys: Promise<MailKeys>;
  private pgpKeyCache: { tag: string; key: Promise<PrivateKey | null> } | null =
    null;
  private fetchRun: Promise<number> | null = null;
  readonly sync: VaultDocSync;
  private library: (options: LibraryOptions) => ZkLibrary | null;
  readonly server: MailServer;

  constructor(options: MailStoreOptions = {}) {
    this.library = options.library ?? sessionLibrary;
    this.server = options.server ?? new MailServer();
    this.keys = options.keys ? Promise.resolve(options.keys) : defaultKeys();
    this.sync = new VaultDocSync({
      app: "mail",
      ...INDEX_LIBRARY,
      docId: () => MAILBOX_DOC_ID,
      serialize: async () => ({
        name: MAILBOX_FILE_NAME,
        data: new Blob([serializeMailbox(this.state.box)], {
          type: "application/json",
        }),
      }),
      delay: options.delay ?? 1500,
      library: options.library ? () => this.library(INDEX_LIBRARY) : undefined,
      storage: options.storage,
    });
  }

  // ---- State ----

  getState = (): MailState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<MailState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** A change made here: shown now, saved to the vault shortly. */
  private change(box: Mailbox) {
    this.set({ box });
    this.sync.changed();
  }

  // ---- Loading ----

  /**
   * After unlocking: read the index from the vault (merged with anything on
   * screen), index any .eml in the vault it doesn't know yet, and fetch the
   * sealed inbox.
   */
  async load(): Promise<"loaded" | "created" | "locked"> {
    const index = this.library(INDEX_LIBRARY);
    if (!index) return "locked";
    this.set({ loading: true, error: null });
    try {
      const docs = await index.list();
      const doc = docs.find((d) => d.docId === MAILBOX_DOC_ID);
      let result: "loaded" | "created" = "loaded";
      if (doc) {
        const opened = await index.open(doc.id);
        if (opened) {
          const remote = parseMailbox(new TextDecoder().decode(opened.data));
          const local = this.state.box;
          // Changes made here that the vault copy doesn't have yet
          const ahead = Object.values(local.messages).some((m) => {
            const r = remote.messages[m.id];
            return !r || m.updatedAt > r.updatedAt;
          });
          this.set({ box: mergeMailboxes(remote, local) });
          this.sync.opened(opened.doc);
          if (ahead) this.sync.changed();
        }
      } else if (!index.isOffline()) {
        await this.sync.saveNow();
        result = "created";
      }
      await this.indexVaultFiles();
      this.set({ loading: false });
      void this.refreshServer();
      return result;
    } catch (e) {
      this.set({ loading: false, error: message(e) });
      throw e;
    }
  }

  /** Index the vault's .eml files that aren't in the mailbox yet. */
  async indexVaultFiles(): Promise<number> {
    const raw = this.library(RAW_LIBRARY);
    if (!raw) return 0;
    const known = new Set<string>();
    for (const m of Object.values(this.state.box.messages))
      if (m.fileId) known.add(m.fileId);
    const fresh = (await raw.list()).filter(
      (d) => !known.has(d.id) && !d.sharedBy,
    );
    let added = 0;
    for (const doc of fresh) {
      const id = doc.docId.startsWith(RAW_DOC_PREFIX)
        ? doc.docId.slice(RAW_DOC_PREFIX.length)
        : `vf_${doc.id}`;
      const existing = this.state.box.messages[id];
      if (existing?.deleted) continue;
      if (existing) {
        // Ours, saved again under a new file id: point the index at it
        this.change(this.withFile(id, doc.id));
        continue;
      }
      try {
        const opened = await raw.open(doc.id);
        if (!opened) continue;
        const { mail, pgp } = await this.unwrap(new Uint8Array(opened.data));
        const r = addMessage(this.state.box, {
          id,
          fileId: doc.id,
          mail,
          folder: id.startsWith("out_") ? "sent" : "inbox",
          receivedAt: mail.date ?? doc.updatedAt,
          isRead: id.startsWith("out_"),
          pgp,
        });
        if (r.added) {
          this.change(r.box);
          added++;
        }
      } catch (e) {
        console.error(`Couldn't read ${doc.name}:`, e);
      }
    }
    return added;
  }

  private withFile(id: string, fileId: string): Mailbox {
    const m = this.state.box.messages[id]!;
    return {
      ...this.state.box,
      messages: {
        ...this.state.box.messages,
        [id]: { ...m, fileId, updatedAt: Date.now() },
      },
    };
  }

  // ---- ZK Store mail ----

  /** Ask the server what mail it has for this vault, and fetch if it can. */
  async refreshServer(): Promise<void> {
    if (!this.library(INDEX_LIBRARY)) return;
    try {
      const status = await this.server.status();
      if (!status) {
        this.set({ server: "none", status: null });
        return;
      }
      this.set({ server: "ready", status });
      await this.ensureKey(status);
      await this.fetchInbox();
    } catch (e) {
      if (isNetworkError(e)) return;
      this.set({ server: "error", error: message(e) });
    }
  }

  /**
   * This vault's mail key: the one in the vault that matches the public key
   * on the server, else a new pair, saved in the vault before the public
   * half is published (so nothing is ever sealed to a key we could lose).
   */
  private async ensureKey(status: MailStatus): Promise<void> {
    const index = this.library(INDEX_LIBRARY);
    if (!index) return;
    const keys: { doc: VaultDoc; stored: StoredMailKey }[] = [];
    for (const doc of await index.list()) {
      if (!doc.docId.startsWith(MAIL_KEY_DOC_PREFIX)) continue;
      const opened = await index.open(doc.id);
      if (!opened) continue;
      try {
        keys.push({
          doc,
          stored: JSON.parse(new TextDecoder().decode(opened.data)),
        });
      } catch {
        /* not ours */
      }
    }
    const current = keys.find((k) => k.stored.publicKey === status.publicKey);
    if (current) {
      this.key = await importMailKey(current.stored);
    } else if (status.publicKey) {
      // The server seals to a key this vault doesn't hold: nothing to open
      // with. Don't replace it silently; say so.
      this.key = null;
      this.set({
        keyFingerprint: await fingerprint(fromBase64(status.publicKey)),
        error:
          "Your mail is sealed to a key that isn't in this vault. Open Mail on the device that set it up.",
      });
      return;
    } else {
      const pair = await generateMailKey();
      const stored = await exportMailKey(pair);
      const fp = await fingerprint(pair.publicKey);
      await index.save({
        docId: `${MAIL_KEY_DOC_PREFIX}${fp}`,
        name: `Mail key ${fp}.json`,
        data: new Blob([JSON.stringify(stored)], { type: "application/json" }),
      });
      const updated = await this.server.setKey(
        pair.publicKey,
        MAIL_KEY_ALGORITHM,
      );
      this.key = pair;
      this.set({ status: updated });
    }
    if (this.key)
      this.set({ keyFingerprint: await fingerprint(this.key.publicKey) });
  }

  /** Take the sealed inbox into the vault. Returns how many messages came in. */
  fetchInbox(): Promise<number> {
    if (this.fetchRun) return this.fetchRun;
    this.fetchRun = this.runFetch().finally(() => {
      this.fetchRun = null;
    });
    return this.fetchRun;
  }

  private async runFetch(): Promise<number> {
    const key = this.key;
    const raw = this.library(RAW_LIBRARY);
    if (!key || !raw || raw.isOffline() || this.state.server !== "ready")
      return 0;
    this.set({ fetching: true });
    let added = 0;
    try {
      let after: string | undefined;
      for (;;) {
        const page = await this.server.listInbox(after);
        for (const item of page.items) {
          const id = `in_${item.id}`;
          if (this.state.box.messages[id]) {
            // Already in the vault (another device, or an earlier try)
            await this.server.ack(item.id);
            continue;
          }
          const plain = await openEnvelope(
            key,
            await this.server.getSealed(item.id),
          );
          const { mail, pgp } = await this.unwrap(plain);
          const doc = await raw.save({
            docId: `${RAW_DOC_PREFIX}${id}`,
            name: `${id}.eml`,
            data: new Blob([plain], { type: "message/rfc822" }),
          });
          const r = addMessage(this.state.box, {
            id,
            fileId: doc.id,
            mail,
            folder: "inbox",
            receivedAt: item.receivedAt,
            pgp,
          });
          this.change(r.box);
          if (r.added) added++;
          // Only once the index with it is in the vault
          await this.sync.saveNow();
          await this.server.ack(item.id);
        }
        if (!page.next) break;
        after = page.next;
      }
      this.set({ lastFetchAt: Date.now(), error: null });
    } catch (e) {
      if (!isNetworkError(e)) this.set({ error: message(e) });
    } finally {
      this.set({ fetching: false });
    }
    return added;
  }

  /** Check for new mail: the sealed inbox and the vault's .eml files. */
  async checkMail(): Promise<number> {
    const fromVault = await this.indexVaultFiles();
    if (this.state.server === "ready")
      return fromVault + (await this.fetchInbox());
    await this.refreshServer();
    return fromVault;
  }

  // ---- OpenPGP ----

  /**
   * Your Desk key as an OpenPGP key, with your mail addresses on it. Null
   * while the vault is locked (or the key can't be read).
   */
  async pgpKey(): Promise<PrivateKey | null> {
    const keys = await (await this.keys).identity().catch(() => null);
    if (!keys) return null;
    const addresses = (this.state.status?.addresses ?? [])
      .map((a) => a.address)
      .sort();
    const tag = `${keys.publicJwk.x}|${addresses.join(",")}`;
    if (this.pgpKeyCache?.tag !== tag) {
      const key = import("./pgp")
        .then(({ deskPgpKey }) =>
          deskPgpKey(
            keys,
            addresses.map((email) => ({ email })),
          ),
        )
        .catch((e) => {
          console.warn("Couldn't make your OpenPGP key:", e);
          return null;
        });
      this.pgpKeyCache = { tag, key };
    }
    return this.pgpKeyCache.key;
  }

  /** Parse raw mail, decrypting and checking it when it's OpenPGP. */
  private async unwrap(
    bytes: Uint8Array,
  ): Promise<{ mail: ParsedMail; pgp: MailMessage["pgp"]; opened?: Opened }> {
    if (!looksSecure(bytes))
      return { mail: await parseEml(bytes), pgp: undefined };
    try {
      const opened = await this.openSecure(bytes);
      return { mail: opened.mail, pgp: pgpMark(opened.security), opened };
    } catch (e) {
      console.warn("Couldn't open OpenPGP mail:", e);
      return { mail: await parseEml(bytes), pgp: undefined };
    }
  }

  private async openSecure(bytes: Uint8Array): Promise<Opened> {
    const [{ openMail }, { readCert }, keys, self] = await Promise.all([
      import("./secureMail"),
      import("./pgp"),
      this.keys,
      this.pgpKey(),
    ]);
    return openMail(bytes, {
      self,
      keysFor: async (address) => {
        const certs = await Promise.all(keys.keysFor(address).map(readCert));
        return certs.filter((c) => c !== null);
      },
    });
  }

  /** How far a message's signature can be trusted, given Contacts. */
  async trust(address: string, security: Security): Promise<Trust> {
    const sig = security.signature;
    if (!sig) return "none";
    if (sig.status !== "good") return sig.status;
    const mine = (this.state.status?.addresses ?? []).some(
      (a) => a.address.toLowerCase() === address.toLowerCase(),
    );
    if (mine) {
      const self = await this.pgpKey();
      return self?.getFingerprint() === sig.signer!.getFingerprint()
        ? "verified"
        : "unverified";
    }
    const [{ sameKey }, keys] = await Promise.all([import("./pgp"), this.keys]);
    for (const k of keys.keysFor(address))
      if (await sameKey(sig.signer!, k)) return "verified";
    return "unverified";
  }

  /**
   * Keep the key a sender's message carried (its Autocrypt header) on their
   * contact, so mail to them is encrypted from then on. Never replaces a
   * different OpenPGP key: that's for the person to decide.
   */
  async learnKey(
    address: string,
    name: string | null,
    security: Security,
    options: { replace?: boolean } = {},
  ): Promise<KeyLearned> {
    const cert = security.autocrypt;
    if (!cert) return "none";
    const [{ sameKey, certContactKey, deskPoint }, keys] = await Promise.all([
      import("./pgp"),
      this.keys,
    ]);
    const have = keys.keysFor(address);
    for (const k of have) if (await sameKey(cert, k)) return "known";
    if (!keys.isContact(address)) return "stranger";
    const otherPgp = have.some(
      (k) => !deskPoint(k) && /pgp/i.test(k.mediaType ?? k.value),
    );
    if (otherPgp && !options.replace) return "changed";
    keys.save({ name: name ?? "", email: address, key: certContactKey(cert) });
    return "saved";
  }

  /** Who can't get encrypted mail yet: the addresses with no key in Contacts. */
  async missingKeys(addresses: string[]): Promise<string[]> {
    const [{ encryptionTarget }, keys] = await Promise.all([
      import("./pgp"),
      this.keys,
    ]);
    const missing: string[] = [];
    for (const a of addresses)
      if (!(await encryptionTarget(keys.keysFor(a)))) missing.push(a);
    return missing;
  }

  private async recipients(mail: OutgoingMail): Promise<Recipient[]> {
    const [{ encryptionTarget }, keys] = await Promise.all([
      import("./pgp"),
      this.keys,
    ]);
    const out: Recipient[] = [];
    const missing: string[] = [];
    const add = async (address: string, hidden: boolean) => {
      const target = await encryptionTarget(keys.keysFor(address));
      if (target) out.push({ packet: target.packet, hidden });
      else missing.push(address);
    };
    for (const a of [...mail.to, ...mail.cc]) await add(a.address, false);
    for (const a of mail.bcc) await add(a.address, true);
    if (missing.length)
      throw new Error(
        `Can't encrypt: no key for ${missing.join(", ")}. Send it unencrypted, or add their key in Contacts.`,
      );
    return out;
  }

  // ---- Reading ----

  /** The message, opened: decrypted and checked when it's OpenPGP (kept for this session). */
  open(id: string): Promise<Opened | null> {
    let p = this.parsed.get(id);
    if (!p) {
      p = this.readRaw(id).then(async (raw) => {
        if (!raw) return null;
        const { mail, opened } = await this.unwrap(raw);
        const result = opened ?? {
          mail,
          security: {
            encrypted: false,
            undecryptable: null,
            signature: null,
            autocrypt: null,
          },
        };
        // Indexed while it couldn't be decrypted (locked key): index it now
        const m = this.state.box.messages[id];
        if (
          m &&
          result.security.encrypted &&
          !result.security.undecryptable &&
          (m.subject !== mail.subject ||
            m.text !== mail.text?.slice(0, m.text.length))
        )
          this.change(reindex(this.state.box, id, mail));
        return result;
      });
      p.catch(() => this.parsed.delete(id));
      this.parsed.set(id, p);
    }
    return p;
  }

  /** The parsed message (decrypted when it's encrypted to you). */
  async read(id: string): Promise<ParsedMail | null> {
    return (await this.open(id))?.mail ?? null;
  }

  async readRaw(id: string): Promise<Uint8Array | null> {
    const m = this.state.box.messages[id];
    const raw = this.library(RAW_LIBRARY);
    if (!m?.fileId || !raw) return null;
    const opened = await raw.open(m.fileId);
    return opened ? new Uint8Array(opened.data) : null;
  }

  // ---- Changes ----

  setFlags(ids: string[], flags: { isRead?: boolean; isStarred?: boolean }) {
    this.change(setFlagsIn(this.state.box, ids, flags));
  }

  move(ids: string[], folder: Folder) {
    this.change(moveIn(this.state.box, ids, folder));
  }

  markSpam(ids: string[], spam: boolean) {
    this.change(markSpamIn(this.state.box, ids, spam));
  }

  /** Delete for good: the index entry and the vault file. */
  async deleteForever(ids: string[]): Promise<void> {
    const files = ids
      .map((id) => this.state.box.messages[id]?.fileId)
      .filter((f): f is string => !!f);
    this.change(removeMessages(this.state.box, ids));
    for (const id of ids) this.parsed.delete(id);
    const raw = this.library(RAW_LIBRARY);
    if (!raw) return;
    for (const f of files) await raw.remove(f).catch(() => {});
  }

  /** Import .eml files picked or dropped: saved in the vault, then indexed. */
  async importFiles(files: File[]): Promise<number> {
    const raw = this.library(RAW_LIBRARY);
    if (!raw) throw new Error("Your vault is locked.");
    let added = 0;
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { mail, pgp } = await this.unwrap(bytes);
      const id = `im_${crypto.randomUUID()}`;
      const doc = await raw.save({
        docId: `${RAW_DOC_PREFIX}${id}`,
        name: `${id}.eml`,
        data: new Blob([bytes], { type: "message/rfc822" }),
      });
      const r = addMessage(this.state.box, {
        id,
        fileId: doc.id,
        mail,
        folder: "inbox",
        isRead: true,
        pgp,
      });
      this.change(r.box);
      if (r.added) added++;
    }
    return added;
  }

  // ---- Sending ----

  /** From addresses this vault may send as. */
  sendAs(): string[] {
    return (this.state.status?.addresses ?? [])
      .filter((a) => a.canSend)
      .map((a) => a.address);
  }

  /**
   * Build the message here, hand it to ZK Store's relay, and keep the copy
   * in Sent (in the vault, like everything else).
   */
  async send(
    mail: OutgoingMail,
    replyTo?: MailMessage,
    options: { encrypt?: boolean } = {},
  ): Promise<SendResult> {
    const status = this.state.status;
    if (this.state.server !== "ready" || !status?.sending)
      throw new Error("Sending isn't set up on your ZK Store server yet.");
    const references = replyTo
      ? [
          ...replyTo.references,
          ...(replyTo.messageId ? [replyTo.messageId] : []),
        ]
      : [];
    const full: OutgoingMail = {
      ...mail,
      inReplyTo: replyTo?.messageId ?? null,
      references,
    };
    // Signed and encrypted when asked; always with your key (Autocrypt) so
    // the people you write to can encrypt back
    const self = await this.pgpKey();
    let eml: string;
    let plain: string;
    if (self) {
      const recipients = options.encrypt ? await this.recipients(full) : null;
      const { buildSecureEml } = await import("./secureMail");
      ({ eml, plain } = await buildSecureEml(full, { self, recipients }));
    } else {
      if (options.encrypt)
        throw new Error(
          "Your Desk key isn't open on this device, so this can't be encrypted.",
        );
      eml = plain = buildEml(full).eml;
    }
    const result = await this.server.send({
      from: mail.from.address,
      recipients: [...mail.to, ...mail.cc, ...mail.bcc].map((a) => a.address),
      eml,
    });
    const id = `out_${crypto.randomUUID()}`;
    const bytes = new TextEncoder().encode(eml);
    const raw = this.library(RAW_LIBRARY);
    let fileId: string | null = null;
    try {
      if (raw)
        fileId = (
          await raw.save({
            docId: `${RAW_DOC_PREFIX}${id}`,
            name: `${id}.eml`,
            data: new Blob([bytes], { type: "message/rfc822" }),
          })
        ).id;
    } catch (e) {
      // Sent all the same; the copy just isn't kept
      console.error("Couldn't keep the sent copy:", e);
    }
    const r = addMessage(this.state.box, {
      id,
      fileId,
      // Indexed from the plain version: the vault copy is what was sent
      mail: await parseEml(new TextEncoder().encode(plain)),
      folder: "sent",
      isRead: true,
      pgp: options.encrypt ? "encrypted" : undefined,
    });
    let box = r.box;
    if (replyTo) box = setFlagsIn(box, [replyTo.id], { isRead: true });
    this.change(box);
    return result;
  }

  /** Locked: take the mail off this device's screen. */
  clear() {
    this.parsed.clear();
    this.key = null;
    this.pgpKeyCache = null;
    this.set({
      box: emptyMailbox(),
      server: "unknown",
      status: null,
      keyFingerprint: null,
      error: null,
    });
  }

  spamModel() {
    return spamModel(this.state.box);
  }
}

export const mailStore = new MailStore();

/** Unlock with a key kept on this device, or finish signing in on ZK Store. */
export function reconnect(): Promise<boolean> {
  if (zkSession.hasSignInAnswer() || zkSession.hasStoredKey())
    return zkSession.restore();
  return Promise.resolve(false);
}

let wasUnlocked = false;
zkSession.subscribe(() => {
  const { status } = zkSession.getState();
  if (status === "unlocked") wasUnlocked = true;
  else if (status === "locked" && wasUnlocked) {
    wasUnlocked = false;
    const sync = mailStore.sync.getState().status;
    if (sync !== "pending" && sync !== "error") mailStore.clear();
  }
});
