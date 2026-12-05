// ZK Store's sealed boxes, as its mail uses them (zk-store
// packages/crypto/src/lib.rs, "Sealed boxes").
//
// Mail arrives from the open internet, so whoever receives it (the
// Cloudflare Email Worker) can't hold the vault key. Instead each claimed
// address has an X25519 key pair: the public key is on ZK Store, the
// private key is kept there only wrapped by the vault key. The receiver
// seals each message to the public key; only a device with the vault open
// can unwrap the private key and open it.
//
//   box  = ephemeral X25519 public key (32) | iv (12) | AES-256-GCM ciphertext+tag
//   key  = HKDF-SHA256(ikm  = X25519(ephemeral, recipient),
//                      salt = "zk-store-seal-v1",
//                      info = "zk-store-seal-v1" | ephemeral public | recipient public)
//
// WebCrypto only, so it needs no WASM; __tests__/seal.test.ts checks it
// against ZK Store's own build both ways.

const LABEL = new TextEncoder().encode("zk-store-seal-v1");
const X25519 = { name: "X25519" } as const;
/** PKCS#8 wrapping of a raw X25519 private key (RFC 8410). */
const PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04,
  0x22, 0x04, 0x20,
]);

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

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  return fromBase64(s.replace(/-/g, "+").replace(/_/g, "/"));
}

function importSecret(secret: Uint8Array): Promise<CryptoKey> {
  if (secret.byteLength !== 32)
    throw new Error("A mailbox private key is 32 bytes");
  const pkcs8 = new Uint8Array(PKCS8_PREFIX.length + 32);
  pkcs8.set(PKCS8_PREFIX, 0);
  pkcs8.set(secret, PKCS8_PREFIX.length);
  return crypto.subtle.importKey("pkcs8", pkcs8, X25519, true, ["deriveBits"]);
}

async function publicOf(
  privateKey: CryptoKey,
): Promise<Uint8Array<ArrayBuffer>> {
  const jwk = await crypto.subtle.exportKey("jwk", privateKey);
  return fromB64url(jwk.x!);
}

/** A new mailbox key pair: the raw 32-byte private key and its public key. */
export async function newMailboxKey(): Promise<{
  secret: Uint8Array<ArrayBuffer>;
  publicKey: Uint8Array<ArrayBuffer>;
}> {
  const pair = (await crypto.subtle.generateKey(X25519, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const pkcs8 = bytes(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return {
    secret: pkcs8.slice(pkcs8.length - 32),
    publicKey: bytes(await crypto.subtle.exportKey("raw", pair.publicKey)),
  };
}

/** The public key of a mailbox private key. */
export async function mailboxPublicKey(
  secret: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return publicOf(await importSecret(secret));
}

async function boxKey(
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
  const info = new Uint8Array(LABEL.length + 64);
  info.set(LABEL, 0);
  info.set(ephemeralPublic, LABEL.length);
  info.set(recipientPublic, LABEL.length + 32);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: LABEL, info },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Seal to a mailbox's public key (what ZK Store does as mail arrives). */
export async function seal(
  recipientPublic: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  if (recipientPublic.byteLength !== 32)
    throw new Error("A mailbox public key is 32 bytes");
  const ephemeral = (await crypto.subtle.generateKey(X25519, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const ephemeralPublic = bytes(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const key = await boxKey(
    ephemeral.privateKey,
    recipientPublic,
    ephemeralPublic,
    recipientPublic,
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = bytes(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes(plaintext)),
  );
  const out = new Uint8Array(32 + 12 + ciphertext.byteLength);
  out.set(ephemeralPublic, 0);
  out.set(iv, 32);
  out.set(ciphertext, 44);
  return out;
}

/** Open a sealed box with the mailbox's private key. Throws if tampered with. */
export async function openSealed(
  secret: Uint8Array,
  box: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  if (box.byteLength < 32 + 12 + 16) throw new Error("Not a sealed box");
  const privateKey = await importSecret(secret);
  const ephemeralPublic = box.slice(0, 32);
  const key = await boxKey(
    privateKey,
    ephemeralPublic,
    ephemeralPublic,
    await publicOf(privateKey),
  );
  return bytes(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: box.slice(32, 44) },
      key,
      box.slice(44),
    ),
  );
}

/** Short, readable fingerprint of a public key, to compare across devices. */
export async function fingerprint(publicKey: Uint8Array): Promise<string> {
  const digest = bytes(await crypto.subtle.digest("SHA-256", bytes(publicKey)));
  return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .replace(/(.{4})(?=.)/g, "$1-");
}
