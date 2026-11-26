// The sealed inbox envelope (docs/MAIL_ZK_STORE.md, "Sealed envelope").
//
// Mail arrives from the open internet, so whoever receives it (the
// Cloudflare Email Worker) can't hold the vault key. Instead each vault has
// a mail key pair: the public key is published on ZK Store, the private key
// lives only inside the vault (an encrypted file). The receiver seals each
// message to the public key; only this app, with the vault unlocked, can
// open it. The server stores envelopes it can't read and can't list for
// anyone but the vault's owner.
//
//   envelope = "ZKM1" | ephemeral X25519 public key (32) | iv (12) | AES-256-GCM ciphertext+tag
//   key      = HKDF-SHA256(ikm = X25519(ephemeral, recipient),
//                          salt = ephemeral public | recipient public,
//                          info = "zk-store mail v1")
//   aad      = "ZKM1" | ephemeral public key
//
// The same code seals (receiver side, and tests) and opens (this app).

export const ENVELOPE_MAGIC = new TextEncoder().encode("ZKM1");
export const MAIL_KEY_ALGORITHM = "X25519-HKDF-SHA256-AES256GCM";
const INFO = new TextEncoder().encode("zk-store mail v1");
const HEADER = ENVELOPE_MAGIC.length + 32;

export interface MailKeyPair {
  /** Raw X25519 public key, 32 bytes. */
  publicKey: Uint8Array;
  privateKey: CryptoKey;
}

/** What's kept in the vault: the private key as a JWK, and the public key. */
export interface StoredMailKey {
  version: 1;
  algorithm: typeof MAIL_KEY_ALGORITHM;
  publicKey: string;
  privateJwk: JsonWebKey;
  createdAt: number;
}

const X25519 = { name: "X25519" } as const;

function bytes(view: ArrayBuffer | Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(view instanceof Uint8Array ? view.slice() : view);
}

export function toBase64(data: Uint8Array): string {
  let bin = "";
  for (const b of data) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function generateMailKey(): Promise<MailKeyPair> {
  const pair = (await crypto.subtle.generateKey(X25519, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  return {
    publicKey: bytes(await crypto.subtle.exportKey("raw", pair.publicKey)),
    privateKey: pair.privateKey,
  };
}

export async function exportMailKey(
  pair: MailKeyPair,
  now = Date.now(),
): Promise<StoredMailKey> {
  return {
    version: 1,
    algorithm: MAIL_KEY_ALGORITHM,
    publicKey: toBase64(pair.publicKey),
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
    createdAt: now,
  };
}

export async function importMailKey(
  stored: StoredMailKey,
): Promise<MailKeyPair> {
  if (stored.version !== 1 || stored.algorithm !== MAIL_KEY_ALGORITHM)
    throw new Error("Unknown mail key format");
  return {
    publicKey: fromBase64(stored.publicKey),
    privateKey: await crypto.subtle.importKey(
      "jwk",
      stored.privateJwk,
      X25519,
      true,
      ["deriveBits"],
    ),
  };
}

/** Short, readable fingerprint of a public key, to compare across devices. */
export async function fingerprint(publicKey: Uint8Array): Promise<string> {
  const digest = bytes(await crypto.subtle.digest("SHA-256", bytes(publicKey)));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{4})(?=.)/g, "$1-");
}

async function aesKey(
  privateKey: CryptoKey,
  peerPublic: Uint8Array,
  ephemeralPublic: Uint8Array,
  recipientPublic: Uint8Array,
): Promise<CryptoKey> {
  const peer = await crypto.subtle.importKey(
    "raw",
    bytes(peerPublic),
    X25519,
    true,
    [],
  );
  const shared = await crypto.subtle.deriveBits(
    { name: "X25519", public: peer },
    privateKey,
    256,
  );
  const ikm = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  const salt = new Uint8Array(64);
  salt.set(ephemeralPublic, 0);
  salt.set(recipientPublic, 32);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: INFO },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Seal a message to a recipient's public key (the receiver's side). */
export async function seal(
  recipientPublic: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array> {
  if (recipientPublic.byteLength !== 32)
    throw new Error("A mail public key is 32 bytes");
  const ephemeral = await generateMailKey();
  const key = await aesKey(
    ephemeral.privateKey,
    recipientPublic,
    ephemeral.publicKey,
    recipientPublic,
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = new Uint8Array(HEADER);
  header.set(ENVELOPE_MAGIC, 0);
  header.set(ephemeral.publicKey, ENVELOPE_MAGIC.length);
  const ciphertext = bytes(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: header },
      key,
      bytes(plaintext),
    ),
  );
  const out = new Uint8Array(HEADER + 12 + ciphertext.byteLength);
  out.set(header, 0);
  out.set(iv, HEADER);
  out.set(ciphertext, HEADER + 12);
  return out;
}

/** Open an envelope with this vault's mail key. Throws if it was tampered with. */
export async function open(
  key: MailKeyPair,
  envelope: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  if (
    envelope.byteLength < HEADER + 12 + 16 ||
    !ENVELOPE_MAGIC.every((b, i) => envelope[i] === b)
  )
    throw new Error("Not a sealed mail envelope");
  const header = envelope.slice(0, HEADER);
  const ephemeralPublic = envelope.slice(ENVELOPE_MAGIC.length, HEADER);
  const iv = envelope.slice(HEADER, HEADER + 12);
  const aes = await aesKey(
    key.privateKey,
    ephemeralPublic,
    ephemeralPublic,
    key.publicKey,
  );
  return bytes(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: header },
      aes,
      envelope.slice(HEADER + 12),
    ),
  );
}
