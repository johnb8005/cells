// OpenPGP for Mail, built on your Desk key.
//
// Your Desk key (packages/people/identity.ts) is an ECDSA P-256 key pair kept
// in your vault. OpenPGP supports P-256 natively (RFC 6637, RFC 9580), so
// instead of making a second key we wrap the same key as an OpenPGP key:
//
//   primary key     ECDSA P-256, exactly your Desk key   certify + sign
//   encryption key  ECDH P-256, derived from your Desk key  encrypt
//
// OpenPGP wants a separate key for encryption, so the subkey is derived:
//
//   t  = SHA-256("Desk OpenPGP encryption subkey v1" || Q) mod n
//   d' = d + t mod n                        (only you: needs your Desk private key)
//   Q' = Q + t·G                            (anyone: needs only your Desk public key)
//
// The public half can be worked out from the public Desk key alone, so
// anyone who already has your Desk key in Contacts (from Messages, a share,
// a vCard) can encrypt mail to you with no key exchange at all. Both keys
// carry a fixed creation time, so the OpenPGP fingerprint is a pure function
// of the Desk public key: every device and every correspondent arrives at
// the same fingerprint.
//
// The full key (with its self-signatures) is what goes to other mail apps:
// the Autocrypt header on every message, and the .asc in Mail settings.
import { p256 } from "@noble/curves/nist.js";
import * as openpgp from "openpgp";
import type { ContactKey } from "@desk/people/contact";

/** Creation time of every Desk-derived OpenPGP key: fixed, so fingerprints are. */
export const DESK_PGP_CREATED = new Date(Date.UTC(2025, 0, 1));
const TWEAK_LABEL = new TextEncoder().encode(
  "Desk OpenPGP encryption subkey v1",
);
/** 1.2.840.10045.3.1.7, NIST P-256 */
const P256_OID = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07];
const ALG_ECDH = 18;
const ALG_ECDSA = 19;
const N = p256.Point.Fn.ORDER;

// ---- small helpers ----

const b64url = (s: string) =>
  Uint8Array.from(
    atob(s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")),
    (c) => c.charCodeAt(0),
  );
const toB64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

function toBig(bytes: Uint8Array): bigint {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}

function to32(n: bigint): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  return out;
}

function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** An OpenPGP MPI: bit length then the bytes, leading zeros dropped. */
function mpi(bytes: Uint8Array): Uint8Array {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const v = bytes.subarray(i);
  const bits = (v.length - 1) * 8 + (32 - Math.clz32(v[0]!));
  return concat([bits >> 8, bits & 0xff], v);
}

const u32 = (n: number) => [
  n >>> 24,
  (n >>> 16) & 0xff,
  (n >>> 8) & 0xff,
  n & 0xff,
];

/** The uncompressed point (04 || x || y) of a P-256 JWK. */
export function pointOf(jwk: Pick<JsonWebKey, "x" | "y">): Uint8Array {
  if (!jwk.x || !jwk.y) throw new Error("Not an EC public key");
  return concat([4], b64url(jwk.x), b64url(jwk.y));
}

async function tweak(Q: Uint8Array): Promise<bigint> {
  const h = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      concat(TWEAK_LABEL, Q) as BufferSource,
    ),
  );
  return toBig(h) % N || 1n;
}

/** Q' = Q + t·G: the encryption subkey's public point, from the Desk public key. */
export async function derivedPublicPoint(Q: Uint8Array): Promise<Uint8Array> {
  const t = await tweak(Q);
  return p256.Point.fromBytes(Q)
    .add(p256.Point.BASE.multiply(t))
    .toBytes(false);
}

/** d' = d + t mod n: the encryption subkey's private scalar. */
export async function derivedPrivateScalar(
  d: Uint8Array,
  Q: Uint8Array,
): Promise<Uint8Array> {
  return to32((toBig(d) + (await tweak(Q))) % N);
}

// ---- building OpenPGP packets from raw key material ----

function publicBody(algorithm: number, Q: Uint8Array): Uint8Array {
  const created = Math.floor(DESK_PGP_CREATED.getTime() / 1000);
  return concat(
    [4],
    u32(created),
    [algorithm, P256_OID.length],
    P256_OID,
    mpi(Q),
    // ECDH: KDF parameters, SHA-256 and AES-128 (the RFC 6637 set for P-256)
    algorithm === ALG_ECDH ? [3, 1, 8, 7] : [],
  );
}

function secretBody(algorithm: number, Q: Uint8Array, d: Uint8Array) {
  const secret = mpi(d);
  let sum = 0;
  for (const b of secret) sum = (sum + b) & 0xffff;
  return concat(publicBody(algorithm, Q), [0], secret, [sum >> 8, sum & 0xff]);
}

async function readPacket<
  T extends { read(b: Uint8Array): Promise<unknown> | unknown },
>(packet: T, bytes: Uint8Array): Promise<T> {
  await packet.read(bytes);
  return packet;
}

/** The public OpenPGP packets for someone's Desk key. */
export async function deskPublicPackets(Q: Uint8Array) {
  return {
    primary: await readPacket(
      new openpgp.PublicKeyPacket(),
      publicBody(ALG_ECDSA, Q),
    ),
    encryption: await readPacket(
      new openpgp.PublicSubkeyPacket(),
      publicBody(ALG_ECDH, await derivedPublicPoint(Q)),
    ),
  };
}

export interface DeskKeyPair {
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
}

export interface PgpUserId {
  name?: string;
  email?: string;
}

/**
 * Your Desk key as a full OpenPGP private key, self-signed for the given
 * user IDs (your mail addresses). Same fingerprint whatever the user IDs.
 */
export async function deskPgpKey(
  keys: DeskKeyPair,
  userIDs: PgpUserId[],
): Promise<openpgp.PrivateKey> {
  if (!keys.privateJwk.d) throw new Error("Not a private key");
  const Q = pointOf(keys.publicJwk);
  const d = b64url(keys.privateJwk.d);
  const primary = await readPacket(
    new openpgp.SecretKeyPacket(),
    secretBody(ALG_ECDSA, Q, d),
  );
  const sub = await readPacket(
    new openpgp.SecretSubkeyPacket(),
    secretBody(
      ALG_ECDH,
      await derivedPublicPoint(Q),
      await derivedPrivateScalar(d, Q),
    ),
  );
  const list = new openpgp.PacketList<openpgp.AnyKeyPacket>();
  list.push(primary, sub);
  const bare = new openpgp.PrivateKey(
    list as openpgp.PacketList<openpgp.AnyPacket>,
  );
  const ids = userIDs
    .map((u) => ({
      ...(u.name ? { name: u.name } : {}),
      ...(u.email && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(u.email)
        ? { email: u.email }
        : {}),
    }))
    .filter((u) => u.name || u.email);
  const { privateKey } = await openpgp.reformatKey({
    privateKey: bare,
    userIDs: ids.length ? ids : [{ name: "Desk" }],
    date: DESK_PGP_CREATED,
    format: "object",
  });
  return privateKey;
}

/** "3F2A 91C0 …": an OpenPGP fingerprint as people compare it. */
export function formatFingerprint(fp: string): string {
  return fp.toUpperCase().match(/.{4}/g)!.join(" ");
}

// ---- contact keys ----

function bytesOf(value: string): {
  text: string | null;
  bin: Uint8Array | null;
} {
  const v = value.trim();
  if (/-----BEGIN PGP/.test(v))
    return { text: v.replace(/\r\n?/g, "\n"), bin: null };
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(v);
  try {
    if (m) {
      if (m[1])
        return {
          text: null,
          bin: Uint8Array.from(atob(m[2]!.replace(/\s+/g, "")), (c) =>
            c.charCodeAt(0),
          ),
        };
      const text = decodeURIComponent(m[2]!);
      return /-----BEGIN PGP/.test(text)
        ? { text, bin: null }
        : { text, bin: null };
    }
    if (/^[A-Za-z0-9+/=\s]+$/.test(v) && v.length > 40)
      return {
        text: null,
        bin: Uint8Array.from(atob(v.replace(/\s+/g, "")), (c) =>
          c.charCodeAt(0),
        ),
      };
  } catch {
    /* not base64 */
  }
  return { text: v, bin: null };
}

/** A Desk key's public point, when the contact key is one (a P-256 JWK). */
export function deskPoint(key: ContactKey | string): Uint8Array | null {
  const { text, bin } = bytesOf(typeof key === "string" ? key : key.value);
  try {
    const jwk = JSON.parse(text ?? new TextDecoder().decode(bin!));
    if (jwk?.kty === "EC" && jwk?.crv === "P-256" && jwk.x && jwk.y)
      return pointOf(jwk);
  } catch {
    /* not JSON */
  }
  return null;
}

const certCache = new Map<string, Promise<openpgp.PublicKey | null>>();

/** An OpenPGP certificate from a contact key (armored, base64 or a data: URI). */
export function readCert(
  key: ContactKey | string,
): Promise<openpgp.PublicKey | null> {
  const value = typeof key === "string" ? key : key.value;
  let p = certCache.get(value);
  if (!p) {
    p = (async () => {
      const { text, bin } = bytesOf(value);
      if (text && /-----BEGIN PGP PUBLIC KEY BLOCK-----/.test(text))
        return (await openpgp.readKey({ armoredKey: text })).toPublic();
      if (bin) return (await openpgp.readKey({ binaryKey: bin })).toPublic();
      return null;
    })().catch(() => null);
    certCache.set(value, p);
  }
  return p;
}

export interface EncryptionTarget {
  /** The key packet the session key is encrypted to. */
  packet: openpgp.PublicKeyPacket | openpgp.PublicSubkeyPacket;
  /** Where it came from: the contact's Desk key or an OpenPGP key. */
  kind: "desk" | "pgp";
  fingerprint: string;
}

/**
 * The key to encrypt to, from a person's contact keys: an OpenPGP key that's
 * valid now, else their Desk key. Null when there's neither.
 */
export async function encryptionTarget(
  keys: ContactKey[],
): Promise<EncryptionTarget | null> {
  for (const k of keys) {
    const cert = await readCert(k);
    if (!cert) continue;
    try {
      const sub = await cert.getEncryptionKey();
      return {
        packet: sub.keyPacket as openpgp.PublicSubkeyPacket,
        kind: "pgp",
        fingerprint: cert.getFingerprint(),
      };
    } catch {
      /* expired, revoked or sign-only: try the next */
    }
  }
  for (const k of keys) {
    const Q = deskPoint(k);
    if (!Q) continue;
    const { primary, encryption } = await deskPublicPackets(Q);
    return {
      packet: encryption,
      kind: "desk",
      fingerprint: primary.getFingerprint(),
    };
  }
  return null;
}

/** Whether `signer` is the key a contact key stands for (same cert or same Desk key). */
export async function sameKey(
  signer: openpgp.PublicKey,
  key: ContactKey,
): Promise<boolean> {
  const Q = deskPoint(key);
  if (Q) {
    const { primary } = await deskPublicPackets(Q);
    return primary.getFingerprint() === signer.getFingerprint();
  }
  const cert = await readCert(key);
  return !!cert && cert.getFingerprint() === signer.getFingerprint();
}

/** A certificate as a contact key, to keep in Contacts. */
export function certContactKey(cert: openpgp.PublicKey): ContactKey {
  return {
    value: cert.armor(),
    mediaType: "application/pgp-keys",
    label: "OpenPGP",
  };
}

// ---- encrypting, decrypting, verifying ----

export interface Recipient {
  packet: EncryptionTarget["packet"];
  /** Bcc: its key ID isn't written, so other recipients can't see it. */
  hidden?: boolean;
}

/**
 * Sign with `self`, then encrypt to `self` (so the Sent copy stays readable)
 * and every recipient. Returns the armored message.
 */
export async function encryptAndSign(
  data: Uint8Array,
  self: openpgp.PrivateKey,
  recipients: Recipient[],
): Promise<string> {
  const sessionKey = {
    data: crypto.getRandomValues(new Uint8Array(32)),
    algorithm: "aes256" as const,
  };
  const message = await openpgp.encrypt({
    message: await openpgp.createMessage({ binary: data }),
    encryptionKeys: self.toPublic(),
    signingKeys: self,
    sessionKey,
    format: "object",
  });
  const extra: object[] = [];
  for (const r of recipients) {
    // Not in the typings, but public: the same call openpgp.encrypt makes
    const PKESK = openpgp.PublicKeyEncryptedSessionKeyPacket as unknown as {
      fromObject(o: object): {
        encrypt(key: EncryptionTarget["packet"]): Promise<void>;
      };
    };
    const pkesk = PKESK.fromObject({
      version: 3,
      encryptionKeyPacket: r.packet,
      anonymousRecipient: !!r.hidden,
      sessionKey: sessionKey.data,
      sessionKeyAlgorithm: openpgp.enums.symmetric.aes256,
    });
    await pkesk.encrypt(r.packet);
    extra.push(pkesk);
  }
  message.packets.unshift(...(extra as unknown as openpgp.AnyPacket[]));
  return message.armor();
}

export interface SignatureCheck {
  /** "good": checks out against `signer`; "bad": doesn't; "unknown": no key to check with. */
  status: "good" | "bad" | "unknown";
  keyId: string;
  signer: openpgp.PublicKey | null;
}

type VerificationResult = openpgp.VerifyMessageResult["signatures"][number];

async function check(
  sigs: VerificationResult[],
  keys: openpgp.PublicKey[],
): Promise<SignatureCheck | null> {
  const sig = sigs[0];
  if (!sig) return null;
  const keyId = sig.keyID.toHex();
  const signer = keys.find((k) => k.getKeys(sig.keyID).length > 0) ?? null;
  if (!signer) {
    await sig.verified.catch(() => {});
    return { status: "unknown", keyId, signer: null };
  }
  try {
    await sig.verified;
    return { status: "good", keyId, signer };
  } catch {
    return { status: "bad", keyId, signer };
  }
}

/** Decrypt (and check the signature inside, when there is one). */
export async function decrypt(
  input: string | Uint8Array,
  self: openpgp.PrivateKey,
  verificationKeys: openpgp.PublicKey[],
): Promise<{ data: Uint8Array; signature: SignatureCheck | null }> {
  const message =
    typeof input === "string"
      ? await openpgp.readMessage({ armoredMessage: input })
      : await openpgp.readMessage({ binaryMessage: input });
  const keys = [...verificationKeys, self.toPublic()];
  const { data, signatures } = await openpgp.decrypt({
    message,
    decryptionKeys: self,
    verificationKeys: keys,
    format: "binary",
  });
  return { data: data as Uint8Array, signature: await check(signatures, keys) };
}

/** Check a detached signature (PGP/MIME multipart/signed). */
export async function verifyDetached(
  data: Uint8Array,
  armoredSignature: string,
  verificationKeys: openpgp.PublicKey[],
): Promise<SignatureCheck | null> {
  const { signatures } = await openpgp.verify({
    message: await openpgp.createMessage({ binary: data }),
    signature: await openpgp.readSignature({ armoredSignature }),
    verificationKeys,
  });
  return check(signatures, verificationKeys);
}

/** Check an inline "BEGIN PGP SIGNED MESSAGE" block; returns its text too. */
export async function verifyCleartext(
  armored: string,
  verificationKeys: openpgp.PublicKey[],
): Promise<{ text: string; signature: SignatureCheck | null }> {
  const message = await openpgp.readCleartextMessage({
    cleartextMessage: armored,
  });
  const { signatures } = await openpgp.verify({ message, verificationKeys });
  return {
    text: message.getText(),
    signature: await check(signatures, verificationKeys),
  };
}

/** Make a detached signature (used in tests, and for signed-only mail). */
export async function signDetached(
  data: Uint8Array,
  self: openpgp.PrivateKey,
): Promise<string> {
  return (await openpgp.sign({
    message: await openpgp.createMessage({ binary: data }),
    signingKeys: self,
    detached: true,
  })) as string;
}

/** The private key as an armored block, for GnuPG, Thunderbird and friends. */
export function exportPrivate(key: openpgp.PrivateKey): string {
  return key.armor();
}

export { toB64url };
