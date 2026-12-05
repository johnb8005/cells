// Opens ZK Store's sealed boxes on the phone, outside the web view: the
// background mail check runs in React Native's own JavaScript, which has no
// WebCrypto. Same format as apps/mail/seal.ts (and zk-store
// packages/crypto, "Sealed boxes"):
//
//   box  = ephemeral X25519 public key (32) | iv (12) | AES-256-GCM ciphertext+tag
//   key  = HKDF-SHA256(ikm  = X25519(recipient secret, ephemeral public),
//                      salt = "zk-store-seal-v1",
//                      info = "zk-store-seal-v1" | ephemeral public | recipient public)
//
// Only decrypts: nothing here needs randomness.
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { gcm } from "@noble/ciphers/aes.js";

const LABEL = new TextEncoder().encode("zk-store-seal-v1");

/** Opens a box sealed to the mailbox whose 32-byte private key is `secret`. Throws if tampered with. */
export function openSealed(secret: Uint8Array, box: Uint8Array): Uint8Array {
  if (secret.length !== 32)
    throw new Error("A mailbox private key is 32 bytes");
  if (box.length < 32 + 12 + 16) throw new Error("Not a sealed box");
  const ephemeral = box.subarray(0, 32);
  const shared = x25519.getSharedSecret(secret, ephemeral);
  const info = new Uint8Array(LABEL.length + 64);
  info.set(LABEL, 0);
  info.set(ephemeral, LABEL.length);
  info.set(x25519.getPublicKey(secret), LABEL.length + 32);
  const key = hkdf(sha256, shared, LABEL, info, 32);
  return gcm(key, box.subarray(32, 44)).decrypt(box.subarray(44));
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

/** Standard or URL-safe base64, padded or not. */
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/-/g, "+").replace(/_/g, "/").replace(/[=\s]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let n = 0;
  for (const c of clean) {
    const v = B64_INDEX.get(c);
    if (v === undefined) throw new Error("Not base64");
    value = (value << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}
