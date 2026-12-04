// Your Desk key: a signing key pair that is yours across every Desk app and
// device, so the people you talk to can tell it's you.
//
// The pair lives in your vault (Contacts/Desk key.deskkey, end-to-end
// encrypted like everything else there), made the first time an app needs it.
// The public half is what goes in other people's address books: Contacts
// keeps it as a vCard KEY (a JWK, labelled "Desk"), so `contactForKey` finds
// who a key belongs to.
//
// Messages signs every message with it. A message whose signature checks out
// against a key in your contacts is shown with that contact's name and photo;
// anything else is shown with the name the sender typed, as before.
import {
  sessionLibrary,
  type LibraryOptions,
  type ZkLibrary,
} from "@desk/zk/zkLibrary";
import { zkSession } from "@desk/zk/zkSession";
import type { ContactKey } from "./contact";
import { keyBytes } from "./directory";

export const IDENTITY_LIBRARY: LibraryOptions = {
  folderName: "Contacts",
  extensions: [".deskkey"],
};
export const IDENTITY_DOC_ID = "desk-identity";
export const IDENTITY_FILE_NAME = "Desk key.deskkey";
export const DESK_KEY_MEDIA_TYPE = "application/jwk+json";
export const DESK_KEY_LABEL = "Desk";

const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNING = { name: "ECDSA", hash: "SHA-256" } as const;

export interface DeskIdentity {
  /** The public key as a contact key value (a data: URI holding the JWK). */
  publicKey: string;
  sign(text: string): Promise<string>;
  /**
   * The key pair itself, for apps that use it in another format (Mail uses
   * it as your OpenPGP key: apps/mail/pgp.ts). Never leaves this device.
   */
  keys: { privateJwk: JsonWebKey; publicJwk: JsonWebKey };
}

interface StoredIdentity {
  v: 1;
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
  createdAt: number;
}

const toB64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/=+$/, "");
const fromB64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );

/** The public JWK in a fixed field order, so the same key is the same bytes. */
export function publicKeyValue(jwk: JsonWebKey): string {
  const json = JSON.stringify({
    crv: jwk.crv,
    kty: jwk.kty,
    x: jwk.x,
    y: jwk.y,
  });
  return `data:${DESK_KEY_MEDIA_TYPE};base64,${toB64(new TextEncoder().encode(json))}`;
}

/** The public key as it goes in a contact. */
export const deskContactKey = (publicKey: string): ContactKey => ({
  value: publicKey,
  mediaType: DESK_KEY_MEDIA_TYPE,
  label: DESK_KEY_LABEL,
});

/** A key that can be a Desk key (an EC P-256 JWK). */
export function isDeskKey(key: ContactKey | string): boolean {
  try {
    const jwk = JSON.parse(new TextDecoder().decode(keyBytes(key)));
    return (
      jwk?.kty === "EC" &&
      jwk?.crv === "P-256" &&
      typeof jwk.x === "string" &&
      typeof jwk.y === "string"
    );
  } catch {
    return false;
  }
}

export async function identityFromJwk(
  stored: Pick<StoredIdentity, "privateJwk" | "publicJwk">,
): Promise<DeskIdentity> {
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    stored.privateJwk,
    ALGORITHM,
    false,
    ["sign"],
  );
  return {
    publicKey: publicKeyValue(stored.publicJwk),
    keys: { privateJwk: stored.privateJwk, publicJwk: stored.publicJwk },
    async sign(text) {
      const sig = await crypto.subtle.sign(
        SIGNING,
        privateKey,
        new TextEncoder().encode(text) as BufferSource,
      );
      return toB64(new Uint8Array(sig));
    },
  };
}

export async function newIdentityKeys(): Promise<StoredIdentity> {
  const pair = await crypto.subtle.generateKey(ALGORITHM, true, [
    "sign",
    "verify",
  ]);
  return {
    v: 1,
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
    publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
    createdAt: Date.now(),
  };
}

const verifyKeys = new Map<string, Promise<CryptoKey | null>>();

/** Whether `sig` is `publicKey`'s signature of `text`. Never throws. */
export async function verifySignature(
  publicKey: string,
  sig: string,
  text: string,
): Promise<boolean> {
  try {
    let key = verifyKeys.get(publicKey);
    if (!key) {
      key = (async () => {
        if (!isDeskKey(publicKey)) return null;
        const jwk = JSON.parse(new TextDecoder().decode(keyBytes(publicKey)));
        return crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, [
          "verify",
        ]);
      })().catch(() => null);
      verifyKeys.set(publicKey, key);
    }
    const k = await key;
    if (!k) return false;
    return await crypto.subtle.verify(
      SIGNING,
      k,
      fromB64(sig) as BufferSource,
      new TextEncoder().encode(text) as BufferSource,
    );
  } catch {
    return false;
  }
}

/**
 * This vault's Desk key: read from the vault, or made and saved there the
 * first time. Null while the vault is locked or offline before it exists.
 */
export async function loadIdentity(
  library: ZkLibrary | null = sessionLibrary(IDENTITY_LIBRARY),
): Promise<DeskIdentity | null> {
  if (!library) return null;
  const docs = await library.list();
  const doc = docs.find((d) => d.docId === IDENTITY_DOC_ID && !d.sharedBy);
  if (doc) {
    const opened = await library.open(doc.id);
    if (opened) {
      const stored = JSON.parse(
        new TextDecoder().decode(opened.data),
      ) as StoredIdentity;
      return identityFromJwk(stored);
    }
  }
  if (library.isOffline()) return null;
  const stored = await newIdentityKeys();
  await library.save({
    docId: IDENTITY_DOC_ID,
    name: IDENTITY_FILE_NAME,
    data: new Blob([JSON.stringify(stored)], { type: "application/json" }),
  });
  return identityFromJwk(stored);
}

// One per vault for the page
let cached: { vaultId: string; identity: Promise<DeskIdentity | null> } | null =
  null;

/** This vault's Desk key, loaded once per page. */
export function myIdentity(): Promise<DeskIdentity | null> {
  const { status, vaultId } = zkSession.getState();
  if (status !== "unlocked" || !vaultId) return Promise.resolve(null);
  if (cached?.vaultId !== vaultId) {
    const identity = loadIdentity().catch((e) => {
      console.warn("Couldn't open your Desk key:", e);
      if (cached?.identity === identity) cached = null;
      return null;
    });
    cached = { vaultId, identity };
  }
  return cached.identity;
}
