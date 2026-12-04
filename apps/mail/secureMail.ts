// Encrypted and signed mail: OpenPGP in MIME.
//
// Sending (RFC 3156 PGP/MIME, the kind Thunderbird, Proton, Mailvelope,
// GnuPG-based clients and Apple Mail with GPG Suite read):
//
//   multipart/encrypted; protocol="application/pgp-encrypted"
//     application/pgp-encrypted     "Version: 1"
//     application/octet-stream      -----BEGIN PGP MESSAGE-----
//                                   (signed, then encrypted: the text part
//                                    with the real Subject inside, RFC 9788;
//                                    the outside Subject is "...")
//
// Every message, encrypted or not, carries an Autocrypt header with your
// public key, so the people you write to learn it without doing anything.
//
// Reading: PGP/MIME encrypted, PGP/MIME signed (multipart/signed), and the
// older inline forms (a "BEGIN PGP MESSAGE" or "BEGIN PGP SIGNED MESSAGE"
// block in the text). The message is shown as if it had arrived in the
// clear, with what was checked kept in `Security`.
import type * as openpgp from "openpgp";
import {
  buildEml,
  messageHeaders,
  newMessageId,
  parseEml,
  protectedHeaders,
  textEntity,
  type OutgoingMail,
  type ParsedMail,
} from "./mime";
import {
  decrypt,
  encryptAndSign,
  readCert,
  verifyCleartext,
  verifyDetached,
  type Recipient,
  type SignatureCheck,
} from "./pgp";

export interface Security {
  /** It came encrypted. */
  encrypted: boolean;
  /** Encrypted, and not to a key here (or the vault is locked): why. */
  undecryptable: string | null;
  signature: SignatureCheck | null;
  /** The sender's key from the Autocrypt header, when it's for the From address. */
  autocrypt: openpgp.PublicKey | null;
}

export interface Opened {
  mail: ParsedMail;
  security: Security;
}

// ---- bytes as "binary strings", so byte-exact parts survive ----

export const latin1 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};
export const fromLatin1 = (s: string): Uint8Array =>
  Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

const crlf = (s: string) => s.replace(/\r?\n/g, "\r\n");

interface Entity {
  /** Unfolded headers, in order: [lower-case name, value, raw folded lines]. */
  headers: [string, string, string][];
  body: string;
}

/** Split a MIME entity (CRLF line endings) into headers and body. */
export function splitEntity(s: string): Entity {
  let end = s.indexOf("\r\n\r\n");
  let head: string;
  let body: string;
  if (s.startsWith("\r\n")) {
    head = "";
    body = s.slice(2);
  } else if (end < 0) {
    head = s;
    body = "";
  } else {
    head = s.slice(0, end);
    body = s.slice(end + 4);
  }
  const headers: [string, string, string][] = [];
  for (const line of head ? head.split("\r\n") : []) {
    if (/^[ \t]/.test(line) && headers.length) {
      const last = headers[headers.length - 1]!;
      last[1] += ` ${line.trim()}`;
      last[2] += `\r\n${line}`;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    headers.push([
      line.slice(0, colon).trim().toLowerCase(),
      line.slice(colon + 1).trim(),
      line,
    ]);
  }
  return { headers, body };
}

const header = (e: Entity, name: string) =>
  e.headers.find(([n]) => n === name)?.[1] ?? "";

/** "multipart/signed; boundary=x; protocol=…" → type and parameters. */
export function contentType(value: string): {
  type: string;
  params: Record<string, string>;
} {
  const type = (value.split(";")[0] ?? "").trim().toLowerCase() || "text/plain";
  const params: Record<string, string> = {};
  const re = /;\s*([^=\s;]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;\s]+)/g;
  for (let m = re.exec(value); m; m = re.exec(value))
    params[m[1]!.toLowerCase()] = m[2]!.startsWith('"')
      ? m[2]!.slice(1, -1).replace(/\\(.)/g, "$1")
      : m[2]!;
  return { type, params };
}

/** The parts of a multipart body, each byte for byte (CRLF before a delimiter excluded). */
export function splitMultipart(body: string, boundary: string): string[] {
  const delim = `--${boundary}`;
  const lines = body.split("\r\n");
  const parts: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    const t = line.replace(/[ \t]+$/, "");
    if (t === delim || t === `${delim}--`) {
      if (current) parts.push(current.join("\r\n"));
      if (t !== delim) return parts;
      current = [];
      continue;
    }
    current?.push(line);
  }
  if (current) parts.push(current.join("\r\n"));
  return parts;
}

function decodeBody(e: Entity): string {
  const cte = header(e, "content-transfer-encoding").toLowerCase();
  if (cte === "base64") {
    try {
      return atob(e.body.replace(/\s+/g, ""));
    } catch {
      return e.body;
    }
  }
  return e.body;
}

const CONTENT_HEADERS = /^(content-|mime-version$)/;
const HIDDEN = new Set([
  "subject",
  "from",
  "to",
  "cc",
  "date",
  "reply-to",
  "message-id",
  "references",
  "in-reply-to",
]);

/**
 * The outer message's headers with an inner entity as its body: what the
 * message would have been in the clear. Protected headers inside win.
 */
function rewrap(outer: Entity, inner: string): string {
  const innerEntity = splitEntity(inner);
  const innerNames = new Set(innerEntity.headers.map(([n]) => n));
  const kept = outer.headers
    .filter(([n]) => !CONTENT_HEADERS.test(n))
    .filter(([n]) => !(HIDDEN.has(n) && innerNames.has(n)))
    .map(([, , raw]) => raw);
  return `${[...kept, "MIME-Version: 1.0"].join("\r\n")}\r\n${inner}`;
}

// ---- Autocrypt ----

/** The Autocrypt header line (folded), for a From address and a public key. */
export function autocryptHeader(
  address: string,
  publicKey: openpgp.PublicKey,
): string {
  const keydata = btoa(latin1(publicKey.write()));
  const folded = keydata.match(/.{1,72}/g)!.join("\r\n ");
  return `Autocrypt: addr=${address}; prefer-encrypt=mutual; keydata=\r\n ${folded}`;
}

async function autocryptOf(
  e: Entity,
  from: string,
): Promise<openpgp.PublicKey | null> {
  const value = header(e, "autocrypt");
  if (!value) return null;
  const attrs: Record<string, string> = {};
  for (const part of value.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    attrs[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
  }
  if (!attrs.keydata || attrs.addr?.toLowerCase() !== from.toLowerCase())
    return null;
  return readCert(
    `data:application/pgp-keys;base64,${attrs.keydata.replace(/\s+/g, "")}`,
  );
}

// ---- sending ----

export interface SecureOptions {
  self: openpgp.PrivateKey;
  /** Everyone's key, To and Cc first, then Bcc (hidden). Null: send in the clear. */
  recipients: Recipient[] | null;
  messageId?: string;
  date?: Date;
}

/**
 * Build a message to send: encrypted and signed when there are recipients'
 * keys, else in the clear. Both carry the Autocrypt header. Also returns
 * the plain equivalent, for the Sent index.
 */
export async function buildSecureEml(
  mail: OutgoingMail,
  options: SecureOptions,
): Promise<{ eml: string; messageId: string; plain: string }> {
  const messageId = options.messageId ?? newMessageId(mail.from);
  const autocrypt = autocryptHeader(mail.from.address, options.self.toPublic());
  const base = { messageId, date: options.date, extraHeaders: [autocrypt] };
  const plain = buildEml(mail, base).eml;
  if (!options.recipients) return { eml: plain, messageId, plain };

  const inner = textEntity(mail.text, {
    contentTypeParams: '; protected-headers="v1"',
    headers: protectedHeaders(mail),
  });
  const armored = await encryptAndSign(
    fromLatin1(inner),
    options.self,
    options.recipients,
  );
  const boundary = `desk-pgp-${crypto.randomUUID()}`;
  const headers = [
    ...messageHeaders(mail, messageId, { ...base, subject: "..." }),
    `Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="${boundary}"`,
  ];
  const body = [
    "This is an OpenPGP/MIME encrypted message (RFC 4880 and 3156)",
    `--${boundary}`,
    "Content-Type: application/pgp-encrypted",
    "Content-Description: PGP/MIME version identification",
    "",
    "Version: 1",
    "",
    `--${boundary}`,
    'Content-Type: application/octet-stream; name="encrypted.asc"',
    "Content-Description: OpenPGP encrypted message",
    'Content-Disposition: inline; filename="encrypted.asc"',
    "",
    crlf(armored.trimEnd()),
    "",
    `--${boundary}--`,
    "",
  ];
  return {
    eml: `${headers.join("\r\n")}\r\n\r\n${body.join("\r\n")}`,
    messageId,
    plain,
  };
}

// ---- reading ----

export interface OpenOptions {
  /** Your key; null while the vault is locked. */
  self: openpgp.PrivateKey | null;
  /** The keys to check a signature from this address with (from Contacts). */
  keysFor: (address: string) => Promise<openpgp.PublicKey[]>;
}

const ARMOR_MESSAGE =
  /-----BEGIN PGP MESSAGE-----[\s\S]*?-----END PGP MESSAGE-----/;
const ARMOR_SIGNED =
  /-----BEGIN PGP SIGNED MESSAGE-----[\s\S]*?-----END PGP SIGNATURE-----/;

async function parse(s: string): Promise<ParsedMail> {
  return parseEml(fromLatin1(s));
}

/** Open a raw message: decrypt and check signatures where it has them. */
export async function openMail(
  raw: Uint8Array,
  options: OpenOptions,
): Promise<Opened> {
  const s = crlf(latin1(raw));
  const outer = splitEntity(s);
  const outerMail = await parse(s);
  const from = outerMail.from.address;
  const security: Security = {
    encrypted: false,
    undecryptable: null,
    signature: null,
    autocrypt: await autocryptOf(outer, from),
  };
  const keys = async () => [
    ...(await options.keysFor(from)),
    ...(security.autocrypt ? [security.autocrypt] : []),
  ];

  /** A multipart/signed entity: check it, and return what was signed. */
  const unsign = async (entity: Entity): Promise<string | null> => {
    const ct = contentType(header(entity, "content-type"));
    if (
      ct.type !== "multipart/signed" ||
      !/pgp-signature/i.test(ct.params.protocol ?? "") ||
      !ct.params.boundary
    )
      return null;
    const [signed, sigPart] = splitMultipart(entity.body, ct.params.boundary);
    if (signed === undefined || sigPart === undefined) return null;
    const armored = decodeBody(splitEntity(sigPart));
    try {
      security.signature = await verifyDetached(
        fromLatin1(signed),
        armored,
        await keys(),
      );
    } catch {
      security.signature = { status: "bad", keyId: "", signer: null };
    }
    return signed;
  };

  const ct = contentType(header(outer, "content-type"));

  // PGP/MIME encrypted
  if (
    ct.type === "multipart/encrypted" &&
    /pgp-encrypted/i.test(ct.params.protocol ?? "") &&
    ct.params.boundary
  ) {
    security.encrypted = true;
    const parts = splitMultipart(outer.body, ct.params.boundary).map(
      splitEntity,
    );
    const payload = parts
      .map(decodeBody)
      .find((b) => b.includes("-----BEGIN PGP MESSAGE-----"));
    if (!options.self || !payload) {
      security.undecryptable = options.self
        ? "There's no encrypted part in this message."
        : "Open your vault to read this encrypted message.";
      return { mail: { ...outerMail, attachments: [] }, security };
    }
    try {
      const { data, signature } = await decrypt(
        payload,
        options.self,
        await keys(),
      );
      security.signature = signature;
      let inner = crlf(latin1(data));
      const unsigned = await unsign(splitEntity(inner));
      if (unsigned !== null) inner = unsigned;
      return { mail: await parse(rewrap(outer, inner)), security };
    } catch (e) {
      security.undecryptable =
        "This message was encrypted to a key you don't have. " +
        (e instanceof Error ? `(${e.message})` : "");
      return { mail: { ...outerMail, attachments: [] }, security };
    }
  }

  // PGP/MIME signed
  const signed = await unsign(outer);
  if (signed !== null)
    return { mail: await parse(rewrap(outer, signed)), security };

  // Inline OpenPGP in the text
  const text = outerMail.text ?? "";
  const inlineMessage = ARMOR_MESSAGE.exec(text);
  if (inlineMessage) {
    security.encrypted = true;
    if (!options.self) {
      security.undecryptable =
        "Open your vault to read this encrypted message.";
      return { mail: outerMail, security };
    }
    try {
      const { data, signature } = await decrypt(
        inlineMessage[0],
        options.self,
        await keys(),
      );
      security.signature = signature;
      const clear = new TextDecoder().decode(data);
      return {
        mail: {
          ...outerMail,
          text: text.replace(inlineMessage[0], clear.replace(/\r\n/g, "\n")),
          html: null,
        },
        security,
      };
    } catch (e) {
      security.undecryptable =
        "This message was encrypted to a key you don't have. " +
        (e instanceof Error ? `(${e.message})` : "");
      return { mail: outerMail, security };
    }
  }
  const inlineSigned = ARMOR_SIGNED.exec(text);
  if (inlineSigned) {
    try {
      const checked = await verifyCleartext(inlineSigned[0], await keys());
      security.signature = checked.signature;
      return {
        mail: {
          ...outerMail,
          text: text.replace(inlineSigned[0], checked.text),
          html: null,
        },
        security,
      };
    } catch {
      security.signature = { status: "bad", keyId: "", signer: null };
    }
  }
  return { mail: outerMail, security };
}
