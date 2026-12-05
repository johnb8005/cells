// The mailbox: one index of every message, kept as an encrypted file in the
// vault (Mail/Mailbox.json). It holds what the list, search, threads and the
// spam filter need; the raw .eml of each message is its own vault file and
// is only opened (and parsed) to read it.
//
// Pure functions only: mailStore.ts owns the state and the vault wiring.
import { plainText, snippetOf, type Address, type ParsedMail } from "./mime";
import {
  buildModel,
  score,
  SPAM_THRESHOLD,
  stats,
  tokenize,
  type SpamFeatures,
  type SpamModel,
} from "./spam";

export const FOLDERS = ["inbox", "sent", "archive", "trash", "spam"] as const;
export type Folder = (typeof FOLDERS)[number];

/** Kept per message for search: enough body to find it by, not the whole. */
export const SEARCH_TEXT_LIMIT = 4000;

export interface MailMessage {
  /** This mailbox's id: "in_{inbox id}", "vf_{vault file id}" or "out_{uuid}". */
  id: string;
  /** The vault file holding the raw .eml. */
  fileId: string | null;
  folder: Folder;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  threadId: string;
  from: Address;
  replyTo: Address[];
  to: Address[];
  cc: Address[];
  subject: string | null;
  snippet: string;
  /** Start of the plain text, for search and the spam filter. */
  text: string;
  htmlOnly: boolean;
  hasAttachments: boolean;
  receivedAt: number;
  isRead: boolean;
  isStarred: boolean;
  /** Spam probability when it arrived; null while the filter is learning. */
  spamScore: number | null;
  /** The person's own mark, which is what trains the filter. */
  trained: "spam" | "ham" | null;
  /** Last change on any device; the newer copy wins when merging. */
  updatedAt: number;
  /** Deleted for good: kept as a marker so other devices drop it too. */
  deleted?: boolean;
  /** OpenPGP: it came (or went) encrypted, or signed in the clear. */
  pgp?: "encrypted" | "signed";
  /** Where ZK Store keeps its sealed copy: deleted there when deleted for good. */
  remote?: { address: string; id: string };
}

export interface Mailbox {
  version: 1;
  messages: Record<string, MailMessage>;
}

export function emptyMailbox(): Mailbox {
  return { version: 1, messages: {} };
}

export function parseMailbox(json: string): Mailbox {
  const data = JSON.parse(json) as Partial<Mailbox>;
  if (data.version !== 1 || typeof data.messages !== "object" || !data.messages)
    throw new Error("Not a Desk mailbox");
  return { version: 1, messages: data.messages };
}

export function serializeMailbox(box: Mailbox): string {
  return JSON.stringify(box);
}

function features(m: MailMessage): SpamFeatures {
  return {
    from: m.from,
    subject: m.subject,
    text: m.text,
    htmlOnly: m.htmlOnly,
    hasAttachments: m.hasAttachments,
  };
}

export function spamModel(box: Mailbox): SpamModel {
  return buildModel(
    Object.values(box.messages)
      .filter((m) => m.trained && !m.deleted)
      .map((m) => ({ features: features(m), spam: m.trained === "spam" })),
  );
}

/**
 * The conversation a message belongs to: the thread of any message it
 * answers that's already here, else the root of its References chain.
 */
export function threadFor(
  box: Mailbox,
  mail: Pick<ParsedMail, "messageId" | "inReplyTo" | "references">,
  fallback: string,
): string {
  const parents = [...mail.references].reverse();
  if (mail.inReplyTo) parents.unshift(mail.inReplyTo);
  if (parents.length) {
    const byMessageId = new Map<string, MailMessage>();
    for (const m of Object.values(box.messages))
      if (m.messageId) byMessageId.set(m.messageId, m);
    for (const p of parents) {
      const found = byMessageId.get(p);
      if (found) return found.threadId;
    }
  }
  return mail.references[0] ?? mail.inReplyTo ?? mail.messageId ?? fallback;
}

export interface NewMessage {
  id: string;
  fileId: string | null;
  mail: ParsedMail;
  /** Where it goes unless the spam filter says otherwise. */
  folder: Folder;
  receivedAt?: number;
  isRead?: boolean;
  pgp?: MailMessage["pgp"];
  remote?: MailMessage["remote"];
}

/** Adds a message (a no-op when its id is already here). */
export function addMessage(
  box: Mailbox,
  input: NewMessage,
  model: SpamModel = spamModel(box),
  now = Date.now(),
): { box: Mailbox; message: MailMessage; added: boolean } {
  const existing = box.messages[input.id];
  if (existing) return { box, message: existing, added: false };
  const { mail } = input;
  const text = plainText(mail);
  const message: MailMessage = {
    id: input.id,
    fileId: input.fileId,
    folder: input.folder,
    messageId: mail.messageId,
    inReplyTo: mail.inReplyTo,
    references: mail.references,
    threadId: threadFor(box, mail, input.id),
    from: mail.from,
    replyTo: mail.replyTo,
    to: mail.to,
    cc: mail.cc,
    subject: mail.subject,
    snippet: snippetOf(text),
    text: text.slice(0, SEARCH_TEXT_LIMIT),
    htmlOnly: !mail.text && !!mail.html,
    hasAttachments: mail.attachments.some((a) => !a.inline || !a.contentId),
    receivedAt: input.receivedAt ?? mail.date ?? now,
    isRead: input.isRead ?? false,
    isStarred: false,
    spamScore: null,
    trained: null,
    updatedAt: now,
    ...(input.pgp ? { pgp: input.pgp } : {}),
    ...(input.remote ? { remote: input.remote } : {}),
  };
  if (input.folder === "inbox" && stats(model).active) {
    message.spamScore = score(model, tokenize(features(message)));
    if (message.spamScore >= SPAM_THRESHOLD) message.folder = "spam";
  }
  return {
    box: { ...box, messages: { ...box.messages, [message.id]: message } },
    message,
    added: true,
  };
}

function updateMany(
  box: Mailbox,
  ids: string[],
  change: (m: MailMessage) => Partial<MailMessage>,
  now: number,
): Mailbox {
  const messages = { ...box.messages };
  for (const id of ids) {
    const m = messages[id];
    if (!m || m.deleted) continue;
    messages[id] = { ...m, ...change(m), updatedAt: now };
  }
  return { ...box, messages };
}

/** What the index knows of a message, refreshed from its decrypted content. */
export function reindex(
  box: Mailbox,
  id: string,
  mail: ParsedMail,
  now = Date.now(),
): Mailbox {
  const text = plainText(mail);
  return updateMany(
    box,
    [id],
    () => ({
      subject: mail.subject,
      snippet: snippetOf(text),
      text: text.slice(0, SEARCH_TEXT_LIMIT),
      htmlOnly: !mail.text && !!mail.html,
      hasAttachments: mail.attachments.some((a) => !a.inline || !a.contentId),
    }),
    now,
  );
}

export function setFlags(
  box: Mailbox,
  ids: string[],
  flags: { isRead?: boolean; isStarred?: boolean },
  now = Date.now(),
): Mailbox {
  return updateMany(box, ids, () => flags, now);
}

export function move(
  box: Mailbox,
  ids: string[],
  folder: Folder,
  now = Date.now(),
): Mailbox {
  return updateMany(box, ids, () => ({ folder }), now);
}

/**
 * Spam feedback. Marking spam files the messages under Spam, "not spam"
 * returns them to the inbox; both replace any earlier mark, and the model
 * is rebuilt from the marks.
 */
export function markSpam(
  box: Mailbox,
  ids: string[],
  spam: boolean,
  now = Date.now(),
): Mailbox {
  return updateMany(
    box,
    ids,
    (m) => ({
      trained: spam ? "spam" : "ham",
      folder: spam ? "spam" : m.folder === "spam" ? "inbox" : m.folder,
    }),
    now,
  );
}

/** Deleted for good. The raw file goes separately (mailStore). */
export function removeMessages(
  box: Mailbox,
  ids: string[],
  now = Date.now(),
): Mailbox {
  return updateMany(
    box,
    ids,
    () => ({
      deleted: true,
      text: "",
      snippet: "",
      subject: null,
      fileId: null,
    }),
    now,
  );
}

export function visible(box: Mailbox): MailMessage[] {
  return Object.values(box.messages).filter((m) => !m.deleted);
}

/** Every word must appear in the sender, recipients, subject or body. */
export function matches(m: MailMessage, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [
    m.from.name,
    m.from.address,
    ...m.to.map((a) => `${a.name ?? ""} ${a.address}`),
    ...m.cc.map((a) => `${a.name ?? ""} ${a.address}`),
    m.subject,
    m.text,
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** A folder's messages, newest first; search looks across every folder but Trash and Spam. */
export function listMessages(
  box: Mailbox,
  folder: Folder,
  query = "",
): MailMessage[] {
  const q = query.trim();
  return visible(box)
    .filter((m) =>
      q
        ? (folder === "trash" || folder === "spam"
            ? m.folder === folder
            : m.folder !== "trash" && m.folder !== "spam") && matches(m, q)
        : m.folder === folder,
    )
    .sort((a, b) => b.receivedAt - a.receivedAt);
}

export function thread(box: Mailbox, threadId: string): MailMessage[] {
  return visible(box)
    .filter((m) => m.threadId === threadId)
    .sort((a, b) => a.receivedAt - b.receivedAt);
}

export function unreadCount(box: Mailbox, folder: Folder): number {
  return visible(box).filter((m) => m.folder === folder && !m.isRead).length;
}

/** Two devices' copies of the mailbox: per message, the newer change wins. */
export function mergeMailboxes(a: Mailbox, b: Mailbox): Mailbox {
  const messages = { ...a.messages };
  for (const [id, m] of Object.entries(b.messages)) {
    const mine = messages[id];
    if (!mine || m.updatedAt > mine.updatedAt) messages[id] = m;
  }
  return { version: 1, messages };
}

/** Recipients for a reply: the sender (or Reply-To), and everyone else for reply all. */
export function replyRecipients(
  m: MailMessage,
  all: boolean,
  self: string[],
): { to: Address[]; cc: Address[] } {
  const mine = new Set(self.map((s) => s.toLowerCase()));
  const sentByMe = mine.has(m.from.address);
  const to = sentByMe ? m.to : m.replyTo.length ? m.replyTo : [m.from];
  if (!all) return { to, cc: [] };
  const seen = new Set(to.map((a) => a.address));
  const cc = [...(sentByMe ? [] : m.to), ...m.cc].filter((a) => {
    if (mine.has(a.address) || seen.has(a.address)) return false;
    seen.add(a.address);
    return true;
  });
  return { to, cc };
}
