// A conversation as it's kept in the vault: one JSON file, shared with
// everyone in it through a ZK Store share, so it's encrypted with the
// share's file key and the server only ever stores ciphertext.
//
// Everyone's copy is a set of messages keyed by id, so copies merge by
// union: whoever saves after someone else just adds what they have. Read
// and delivery markers are per person and only move forward.

export const CHAT_EXTENSION = ".chat";
export const CHAT_MIME = "application/vnd.desk.chat+json";

export interface ChatMessage {
  id: string;
  /** Who sent it: "owner", or their member id in the share. */
  by: string;
  /** Their name when they sent it. */
  name: string;
  text: string;
  /** When it was sent (ms since epoch, the sender's clock). */
  at: number;
  /** The sender's Desk key (see @desk/people/identity), when they have one. */
  key?: string;
  /** The key's signature of `signedText(chat id, message)`. */
  sig?: string;
}

export interface ReadMarker {
  name: string;
  /** The `at` of the newest message they've seen. */
  at: number;
}

export interface Chat {
  v: 1;
  /** The conversation's own id, the same for everyone in it (signatures name it). */
  id?: string;
  /**
   * A one-to-one conversation started from someone's profile code (see
   * hello.ts): shown under the other person's name.
   */
  direct?: true;
  messages: ChatMessage[];
  read: Record<string, ReadMarker>;
  /**
   * Delivery markers: the newest message each person's Desk has received,
   * read or not (the second grey tick). Older copies of Desk leave it out.
   */
  got: Record<string, ReadMarker>;
}

/** What goes over the live channel. */
export type ChatOp =
  | { t: "msg"; message: ChatMessage }
  | { t: "read"; by: string; marker: ReadMarker }
  | { t: "got"; by: string; marker: ReadMarker };

export type ChatSignal = { typing: boolean; name: string; by: string };

/** Longest message, so one always fits in a live channel message. */
export const MAX_MESSAGE_LENGTH = 8000;

export const emptyChat = (id?: string, direct = false): Chat => ({
  v: 1,
  ...(id ? { id } : {}),
  ...(direct ? { direct: true as const } : {}),
  messages: [],
  read: {},
  got: {},
});

/**
 * What a sender signs: the conversation, the message and their key, so a
 * signed message can't be passed off in another conversation or as someone
 * else's.
 */
export const signedText = (
  chatId: string,
  m: Pick<ChatMessage, "id" | "at" | "text" | "key">,
) => `desk-chat-v1\n${chatId}\n${m.id}\n${m.at}\n${m.key ?? ""}\n${m.text}`;

const byTime = (a: ChatMessage, b: ChatMessage) =>
  a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function isMessage(m: unknown): m is ChatMessage {
  const x = m as ChatMessage;
  return (
    !!x &&
    typeof x.id === "string" &&
    typeof x.by === "string" &&
    typeof x.name === "string" &&
    typeof x.text === "string" &&
    typeof x.at === "number" &&
    (x.key === undefined || typeof x.key === "string") &&
    (x.sig === undefined || typeof x.sig === "string")
  );
}

export function parseChat(text: string): Chat {
  if (!text.trim()) return emptyChat();
  const raw = JSON.parse(text) as Partial<Chat>;
  const chat = emptyChat(
    typeof raw.id === "string" ? raw.id : undefined,
    raw.direct === true,
  );
  for (const m of Array.isArray(raw.messages) ? raw.messages : [])
    if (isMessage(m)) chat.messages.push(m);
  chat.messages.sort(byTime);
  for (const key of ["read", "got"] as const)
    for (const [by, r] of Object.entries(raw[key] ?? {}))
      if (r && typeof r.at === "number")
        chat[key][by] = { name: String(r.name ?? ""), at: r.at };
  return chat;
}

export const serializeChat = (chat: Chat): string => JSON.stringify(chat);

/** Everything in either copy. */
export function mergeChats(a: Chat, b: Chat): Chat {
  const messages = new Map<string, ChatMessage>();
  for (const m of a.messages) messages.set(m.id, m);
  for (const m of b.messages) if (!messages.has(m.id)) messages.set(m.id, m);
  const newest = (
    x: Record<string, ReadMarker>,
    y: Record<string, ReadMarker>,
  ) => {
    const out = { ...x };
    for (const [by, r] of Object.entries(y))
      if (!out[by] || r.at > out[by]!.at) out[by] = r;
    return out;
  };
  const merged: Chat = {
    v: 1,
    messages: [...messages.values()].sort(byTime),
    read: newest(a.read, b.read),
    got: newest(a.got ?? {}, b.got ?? {}),
  };
  const id = a.id ?? b.id;
  if (id) merged.id = id;
  if (a.direct || b.direct) merged.direct = true;
  return merged;
}

/** Applies a live op; returns the same object when nothing changed. */
export function applyOp(chat: Chat, op: ChatOp): Chat {
  if (op.t === "msg") {
    if (!isMessage(op.message)) return chat;
    if (chat.messages.some((m) => m.id === op.message.id)) return chat;
    return {
      ...chat,
      messages: [...chat.messages, op.message].sort(byTime),
    };
  }
  if (op.t === "read" || op.t === "got") {
    if (typeof op.by !== "string" || typeof op.marker?.at !== "number")
      return chat;
    const markers = chat[op.t] ?? {};
    const current = markers[op.by];
    if (current && current.at >= op.marker.at) return chat;
    return { ...chat, [op.t]: { ...markers, [op.by]: op.marker } };
  }
  return chat;
}

export function newMessage(
  by: string,
  name: string,
  text: string,
  at = Date.now(),
): ChatMessage {
  return { id: crypto.randomUUID(), by, name, text, at };
}

/** Messages from others that `me` hasn't seen. */
export function unreadCount(chat: Chat, me: string): number {
  const seen = chat.read[me]?.at ?? 0;
  return chat.messages.filter((m) => m.by !== me && m.at > seen).length;
}

export const lastMessage = (chat: Chat): ChatMessage | null =>
  chat.messages[chat.messages.length - 1] ?? null;

/**
 * Who has seen `me`'s newest message, for the "Seen by" line under it.
 * Empty when someone else spoke last or nobody has seen it yet.
 */
export function seenBy(chat: Chat, me: string): string[] {
  const last = lastMessage(chat);
  if (!last || last.by !== me) return [];
  return Object.entries(chat.read)
    .filter(([by, r]) => by !== me && r.at >= last.at)
    .map(([, r]) => r.name || "Someone");
}

/** The newest message from someone else, which `me` can say it received. */
export function newestFromOthers(chat: Chat, me: string): ChatMessage | null {
  for (let i = chat.messages.length - 1; i >= 0; i--)
    if (chat.messages[i]!.by !== me) return chat.messages[i]!;
  return null;
}

/** Where one of your messages is, like WhatsApp's ticks. */
export type Delivery = "pending" | "sent" | "delivered" | "read";

export interface Receipts {
  /** Everyone else known to be in the conversation, by id. */
  others: string[];
  read: { by: string; name: string }[];
  /** Received but not read yet. */
  delivered: { by: string; name: string }[];
  status: Exclude<Delivery, "pending">;
}

/**
 * Who has read and who has received message `m` (one of `me`'s). Read by
 * everyone is "read" (blue ticks), received by everyone "delivered" (grey
 * ticks), else "sent". "Everyone" is the people this conversation has heard
 * from: someone who joined and never opened it isn't counted yet.
 */
export function receiptsFor(chat: Chat, me: string, m: ChatMessage): Receipts {
  const names = new Map<string, string>();
  for (const x of chat.messages) if (x.by !== me) names.set(x.by, x.name);
  for (const markers of [chat.read, chat.got ?? {}])
    for (const [by, r] of Object.entries(markers))
      if (by !== me && (!names.has(by) || r.name))
        names.set(by, r.name || names.get(by) || "");
  const others = [...names.keys()];
  const read: Receipts["read"] = [];
  const delivered: Receipts["delivered"] = [];
  for (const by of others) {
    const name = names.get(by) || "Someone";
    if ((chat.read[by]?.at ?? -1) >= m.at) read.push({ by, name });
    else if ((chat.got?.[by]?.at ?? -1) >= m.at) delivered.push({ by, name });
  }
  const status =
    others.length === 0
      ? "sent"
      : read.length === others.length
        ? "read"
        : read.length + delivered.length === others.length
          ? "delivered"
          : "sent";
  return { others, read, delivered, status };
}

/** Everyone who has written here or read it, except `me`. */
export function participants(chat: Chat, me: string): string[] {
  const names = new Map<string, string>();
  for (const m of chat.messages) if (m.by !== me) names.set(m.by, m.name);
  for (const [by, r] of Object.entries(chat.read))
    if (by !== me && !names.has(by) && r.name) names.set(by, r.name);
  return [...new Set(names.values())];
}

/** The conversation's name from its file name. */
export const chatTitle = (fileName: string) =>
  fileName.replace(/\.chat$/i, "").trim() || "Conversation";

/** A file name for a new conversation. */
export function chatFileName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${clean || "Conversation"}${CHAT_EXTENSION}`;
}

/** "14:05" today, "Mon" this week, "3 Nov" this year, else "3 Nov 2025". */
export function formatListTime(at: number, now = Date.now()): string {
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString())
    return date.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  const days = (today.getTime() - date.getTime()) / 86_400_000;
  if (days < 6 && days > 0)
    return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

/** A day heading in the chat: "Today", "Yesterday" or the date. */
export function formatDay(at: number, now = Date.now()): string {
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
