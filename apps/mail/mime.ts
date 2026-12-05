// Mail is parsed here, in the browser: the server only ever holds a sealed
// or vault-encrypted .eml, so reading one means parsing it on this device.
// postal-mime does the MIME work; this file turns its output into what the
// app shows and builds the messages it sends.
import PostalMime, {
  addressParser,
  type Address as PostalAddress,
} from "postal-mime";

export interface Address {
  name: string | null;
  address: string;
}

export interface ParsedAttachment {
  filename: string | null;
  mimeType: string;
  size: number;
  contentId: string | null;
  inline: boolean;
  content: Uint8Array;
}

export interface ParsedMail {
  messageId: string | null;
  inReplyTo: string | null;
  /** References chain, oldest first. */
  references: string[];
  from: Address;
  replyTo: Address[];
  to: Address[];
  cc: Address[];
  subject: string | null;
  /** Epoch ms from the Date header, null when missing or unreadable. */
  date: number | null;
  text: string | null;
  html: string | null;
  attachments: ParsedAttachment[];
}

function flatten(list: PostalAddress[] | PostalAddress | undefined): Address[] {
  if (!list) return [];
  const items = Array.isArray(list) ? list : [list];
  const out: Address[] = [];
  for (const a of items) {
    if (a.group) out.push(...flatten(a.group));
    else if (a.address)
      out.push({ name: a.name || null, address: a.address.toLowerCase() });
  }
  return out;
}

/** "<a@b> <c@d>" → ["a@b", "c@d"] */
export function messageIds(value: string | undefined | null): string[] {
  if (!value) return [];
  const ids = value.match(/<[^<>\s]+>/g);
  if (ids) return ids.map((id) => id.slice(1, -1));
  return value.split(/\s+/).filter(Boolean);
}

function toBytes(content: ArrayBuffer | Uint8Array | string): Uint8Array {
  if (typeof content === "string") return new TextEncoder().encode(content);
  return content instanceof Uint8Array ? content : new Uint8Array(content);
}

export async function parseEml(
  raw: Uint8Array | ArrayBuffer | string,
): Promise<ParsedMail> {
  const email = await PostalMime.parse(raw, {
    attachmentEncoding: "arraybuffer",
  });
  const from = flatten(email.from)[0] ??
    flatten(email.sender)[0] ?? { name: null, address: "" };
  const date = email.date ? Date.parse(email.date) : NaN;
  return {
    messageId: messageIds(email.messageId)[0] ?? null,
    inReplyTo: messageIds(email.inReplyTo)[0] ?? null,
    references: messageIds(email.references),
    from,
    replyTo: flatten(email.replyTo),
    to: flatten(email.to),
    cc: flatten(email.cc),
    subject: email.subject?.trim() || null,
    date: Number.isFinite(date) ? date : null,
    text: email.text ?? null,
    html: email.html ?? null,
    attachments: email.attachments.map((a) => {
      const content = toBytes(a.content);
      return {
        filename: a.filename,
        mimeType: a.mimeType,
        size: content.byteLength,
        contentId: a.contentId ? a.contentId.replace(/^<|>$/g, "") : null,
        inline: a.disposition === "inline" || !!a.related,
        content,
      };
    }),
  };
}

/** Whether raw mail may carry OpenPGP (encrypted, signed or a key): a cheap check. */
export function looksSecure(raw: Uint8Array): boolean {
  const head = raw.subarray(0, Math.min(raw.length, 1 << 20));
  let s = "";
  for (let i = 0; i < head.length; i += 0x8000)
    s += String.fromCharCode(...head.subarray(i, i + 0x8000));
  return (
    /multipart\/(encrypted|signed)/i.test(s) ||
    s.includes("-----BEGIN PGP ") ||
    /^autocrypt:/im.test(s)
  );
}

/** Text for the list and for search: the plain body, else the HTML's text. */
export function plainText(mail: Pick<ParsedMail, "text" | "html">): string {
  if (mail.text) return mail.text;
  if (!mail.html) return "";
  return mail.html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

export function snippetOf(text: string, length = 160): string {
  const flat = text
    .split("\n")
    .filter((l) => !l.startsWith(">"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

export function formatAddress(a: Address): string {
  return a.name ? `${a.name} <${a.address}>` : a.address;
}

/** "Ann <a@x.com>, b@y.com; c@z.com" → addresses. Bad entries are dropped. */
export function parseAddressList(input: string): Address[] {
  const list = addressParser(input.replace(/;/g, ","), { flatten: true });
  const out: Address[] = [];
  for (const a of list) {
    const address = (a.address ?? "").trim().toLowerCase();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) continue;
    out.push({ name: a.name?.trim() || null, address });
  }
  return out;
}

// ---- Building messages to send ----

function base64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** RFC 2047 encoded word, only when the text isn't plain ASCII. */
export function encodeHeader(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: ASCII check
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${base64Utf8(value)}?=`;
}

function headerAddress(a: Address): string {
  if (!a.name) return a.address;
  const name = encodeHeader(a.name);
  const quoted =
    name === a.name && /[(),:;<>@[\]\\".]/.test(name)
      ? `"${name.replace(/["\\]/g, "\\$&")}"`
      : name;
  return `${quoted} <${a.address}>`;
}

function wrap76(s: string): string {
  return s.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

export interface OutgoingMail {
  from: Address;
  to: Address[];
  cc: Address[];
  /** Envelope only: never written in the headers. */
  bcc: Address[];
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
}

export function newMessageId(from: Address): string {
  const domain = from.address.split("@")[1] || "desk.local";
  return `${crypto.randomUUID()}@${domain}`;
}

export interface EmlOptions {
  messageId?: string;
  date?: Date;
  /** More header lines, already folded (Autocrypt). */
  extraHeaders?: string[];
  /** The Subject header's value, when it's not the mail's (encrypted mail shows "..."). */
  subject?: string;
}

/** The message's headers, up to and including MIME-Version. */
export function messageHeaders(
  mail: OutgoingMail,
  messageId: string,
  options: EmlOptions = {},
): string[] {
  return [
    `From: ${headerAddress(mail.from)}`,
    `To: ${mail.to.map(headerAddress).join(", ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(headerAddress).join(", ")}`] : []),
    `Subject: ${encodeHeader(options.subject ?? mail.subject)}`,
    `Date: ${(options.date ?? new Date()).toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${messageId}>`,
    ...(mail.inReplyTo ? [`In-Reply-To: <${mail.inReplyTo}>`] : []),
    ...(mail.references?.length
      ? [`References: ${mail.references.map((r) => `<${r}>`).join(" ")}`]
      : []),
    ...(options.extraHeaders ?? []),
    "MIME-Version: 1.0",
  ];
}

/**
 * The plain text body as a MIME entity: its Content-* headers, a blank line,
 * the body. `headers` go first (protected headers in encrypted mail).
 */
export function textEntity(
  text: string,
  options: { contentTypeParams?: string; headers?: string[] } = {},
): string {
  const lines = [
    `Content-Type: text/plain; charset=utf-8${options.contentTypeParams ?? ""}`,
    ...(options.headers ?? []),
    "Content-Transfer-Encoding: base64",
  ];
  const body = wrap76(base64Utf8(text.replace(/\r?\n/g, "\r\n")));
  return `${lines.join("\r\n")}\r\n\r\n${body}\r\n`;
}

/** Protected headers for an encrypted part (RFC 9788): what the outside hides. */
export function protectedHeaders(mail: OutgoingMail): string[] {
  return [
    `From: ${headerAddress(mail.from)}`,
    `To: ${mail.to.map(headerAddress).join(", ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(headerAddress).join(", ")}`] : []),
    `Subject: ${encodeHeader(mail.subject)}`,
  ];
}

/** An RFC 5322 message (CRLF line endings), plain text in UTF-8. */
export function buildEml(
  mail: OutgoingMail,
  options: EmlOptions = {},
): { eml: string; messageId: string } {
  const messageId = options.messageId ?? newMessageId(mail.from);
  const headers = messageHeaders(mail, messageId, options);
  return {
    eml: `${headers.join("\r\n")}\r\n${textEntity(mail.text)}`,
    messageId,
  };
}
