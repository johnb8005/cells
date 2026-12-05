// The background mail check: which messages arrived on ZK Store since the
// last look, and what their notifications say. Plain logic over `fetch`,
// so it runs the same in the background task and in tests.
//
// What the phone keeps (MailWatch, in the Android keystore through
// expo-secure-store; Desk's Mail sets it up, apps/mail/phoneNotify.ts):
//   - a read-only mail token for the vault's addresses: it lists and reads
//     their sealed mail and nothing else (no sending, no deleting, no
//     vault), and ends when it expires, is revoked, or the vault key rotates;
//   - each address's mailbox private key, unless previews are off, to open
//     the sender and subject on the phone. They never leave it.
// Notifications are made here, so no push service sees anything.
import { mailNote, type MailMeta } from "./headers";
import { fromBase64, openSealed } from "./sealed";

export interface WatchedMailbox {
  address: string;
  /** The mailbox private key, base64; absent when previews are off. */
  secret?: string;
}

export interface MailWatch {
  v: 1;
  /** ZK Store's address, such as https://zk.nexys.io */
  server: string;
  /** Read-only mail token. */
  token: string;
  tokenId: string;
  /** When the token stops working (unix seconds). */
  expiresAt: number;
  mailboxes: WatchedMailbox[];
  /** Per address: newest message already notified or seen (unix seconds). */
  seen: Record<string, number>;
  /** Ids already notified, newest last, so mail in the same second isn't repeated. */
  notified: string[];
  /** Set when ZK Store stopped taking the token: Mail on the phone renews it. */
  paused?: boolean;
}

export interface NewMail {
  /** ZK Store's message id (mail_…). */
  id: string;
  address: string;
  /** Unix seconds. */
  at: number;
  title: string;
  body: string;
}

export interface CheckResult {
  watch: MailWatch;
  /** Newest first. */
  mail: NewMail[];
  /** "unauthorized": the token expired, was revoked, or the vault key changed. */
  status: "ok" | "unauthorized" | "error";
}

interface Entry {
  id: string;
  folder: string;
  at: number;
  meta?: string;
}

const KEEP_NOTIFIED = 200;

function openMeta(
  secret: string | undefined,
  meta: string | undefined,
): MailMeta | null {
  if (!secret || !meta) return null;
  try {
    const plain = openSealed(fromBase64(secret), fromBase64(meta));
    return JSON.parse(new TextDecoder().decode(plain)) as MailMeta;
  } catch {
    return null;
  }
}

/** Lists each watched mailbox's inbox since the last look. */
export async function checkMail(
  watch: MailWatch,
  fetchImpl: typeof fetch = fetch,
): Promise<CheckResult> {
  if (watch.paused) return { watch, mail: [], status: "unauthorized" };
  const seen = { ...watch.seen };
  const notified = new Set(watch.notified);
  const mail: NewMail[] = [];
  let status: CheckResult["status"] = "ok";
  const base = watch.server.replace(/\/+$/, "");
  for (const box of watch.mailboxes) {
    const since = seen[box.address];
    const q = since === undefined ? "" : `&since=${Math.max(0, since - 1)}`;
    let entries: Entry[];
    try {
      const res = await fetchImpl(
        `${base}/mail/${encodeURIComponent(box.address)}/messages?folder=inbox${q}`,
        { headers: { Authorization: `Bearer ${watch.token}` } },
      );
      if (res.status === 401) {
        status = "unauthorized";
        break;
      }
      // Given up on another device: nothing to watch there any more
      if (res.status === 404) continue;
      if (!res.ok) {
        status = "error";
        continue;
      }
      entries = ((await res.json()) as { messages: Entry[] }).messages;
    } catch {
      status = "error";
      continue;
    }
    const newest = entries.reduce((n, e) => Math.max(n, e.at), since ?? 0);
    // An address seen for the first time: start from now, quietly
    if (since !== undefined) {
      for (const e of entries) {
        if (e.folder !== "inbox" || e.at < since || notified.has(e.id))
          continue;
        notified.add(e.id);
        mail.push({
          id: e.id,
          address: box.address,
          at: e.at,
          ...mailNote(openMeta(box.secret, e.meta), box.address),
        });
      }
    }
    seen[box.address] = newest;
  }
  mail.sort((a, b) => b.at - a.at);
  return {
    watch: {
      ...watch,
      seen,
      notified: [...notified].slice(-KEEP_NOTIFIED),
      paused: status === "unauthorized" ? true : watch.paused,
    },
    mail,
    status,
  };
}

/** Mail on the phone took everything up to `at` (unix seconds) in: nothing to notify before it. */
export function markSeen(
  watch: MailWatch,
  address: string,
  at: number,
): MailWatch {
  if (!watch.mailboxes.some((m) => m.address === address)) return watch;
  return {
    ...watch,
    seen: { ...watch.seen, [address]: Math.max(watch.seen[address] ?? 0, at) },
  };
}

/** Whether `value` is a MailWatch Desk's Mail could have sent. */
export function isMailWatch(value: unknown): value is MailWatch {
  const w = value as MailWatch | null;
  return (
    !!w &&
    w.v === 1 &&
    typeof w.server === "string" &&
    /^https:\/\//.test(w.server) &&
    typeof w.token === "string" &&
    typeof w.tokenId === "string" &&
    typeof w.expiresAt === "number" &&
    Array.isArray(w.mailboxes) &&
    w.mailboxes.every(
      (m) =>
        typeof m?.address === "string" &&
        (m.secret === undefined || typeof m.secret === "string"),
    ) &&
    typeof w.seen === "object" &&
    w.seen !== null &&
    Array.isArray(w.notified)
  );
}
