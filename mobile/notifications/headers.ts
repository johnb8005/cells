// What a mail notification shows: the sender's name and the subject, from
// the headers ZK Store sealed into its index as the message arrived. They
// are as written in the message, so RFC 2047 encoded words
// (=?UTF-8?B?…?=) are decoded here.
import { fromBase64 } from "./sealed";

/** The sealed `meta` of a mailbox index entry, once opened. */
export interface MailMeta {
  from?: string;
  subject?: string;
}

function decodeBytes(bytes: Uint8Array, charset: string): string {
  const c = charset.toLowerCase();
  if (c === "utf-8" || c === "utf8" || c === "us-ascii")
    return new TextDecoder().decode(bytes);
  // Latin-1 and Windows-1252 cover nearly all the rest; close enough for a notification
  return String.fromCharCode(...bytes);
}

function qDecode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "_") out.push(0x20);
    else if (c === "=" && /^[0-9a-f]{2}$/i.test(s.slice(i + 1, i + 3))) {
      out.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(c.charCodeAt(0) & 0xff);
  }
  return Uint8Array.from(out);
}

/** Decodes RFC 2047 encoded words; text that isn't one stays as is. */
export function decodeWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?") // whitespace between encoded words goes
    .replace(
      /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
      (word, charset: string, encoding: string, text: string) => {
        try {
          const bytes =
            encoding.toLowerCase() === "b" ? fromBase64(text) : qDecode(text);
          return decodeBytes(bytes, charset.replace(/\*.*$/, ""));
        } catch {
          return word;
        }
      },
    );
}

/** "Ada Lovelace <ada@example.com>" → "Ada Lovelace"; a bare address stays. */
export function senderName(from: string): string {
  const decoded = decodeWords(from).trim();
  const named = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(decoded);
  if (named) return named[1]!.trim() || named[2]!.trim();
  return decoded.replace(/^<|>$/g, "");
}

export interface MailNote {
  title: string;
  body: string;
}

/** The title and text of one new message's notification. */
export function mailNote(meta: MailMeta | null, address: string): MailNote {
  const from = meta?.from ? senderName(meta.from) : "";
  const subject = meta?.subject ? decodeWords(meta.subject).trim() : "";
  return {
    title: from || "New email",
    body: subject || (from ? "(no subject)" : `To ${address}`),
  };
}
