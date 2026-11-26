// Looking people up by their public key, for the other Desk apps (Messages,
// Mail, sharing). Contacts keeps each person's keys as vCard KEY properties;
// this is the read side:
//
//   import { keysFor, contactForKey } from "@desk/contacts/directory";
//   keysFor("ada@example.com")       // Ada's public keys
//   contactForKey(someonesKey)       // who a key belongs to, if anyone
//
// It reads the address book on this device (the copy of the vault's
// Contacts.vcf that Contacts keeps), so it works offline and answers
// immediately. It's empty until Contacts has opened the vault on this device.
import {
  displayName,
  keyMediaType,
  type Contact,
  type ContactKey,
} from "./contact";
import { contactsStore, type ContactsStore } from "./contactsStore";

/** The key's bytes: a data: URI's content, or the key text. */
export function keyBytes(key: ContactKey | string): Uint8Array {
  const value = (typeof key === "string" ? key : key.value).trim();
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(value);
  if (m) {
    if (m[1]) {
      const bin = atob(m[2]!.replace(/\s+/g, ""));
      return Uint8Array.from(bin, (c) => c.charCodeAt(0));
    }
    return new TextEncoder().encode(decodeURIComponent(m[2]!));
  }
  return new TextEncoder().encode(value.replace(/\r\n?/g, "\n"));
}

/**
 * A SHA-256 fingerprint of the key, for checking it with its owner out loud
 * or side by side: "3F2A 91C0 …", 16 groups of 4.
 */
export async function fingerprint(key: ContactKey | string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", keyBytes(key) as BufferSource),
  );
  const hex = [...digest]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return hex.match(/.{4}/g)!.join(" ");
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export interface KeyMatch {
  contact: Contact;
  key: ContactKey;
}

export interface Directory {
  /** Contacts with this email address (any case). */
  byEmail(email: string): Contact[];
  /**
   * A person's public keys, preferred first, by email address or contact id.
   * Pass a media type to only get one kind (application/pgp-keys…).
   */
  keysFor(emailOrId: string, mediaType?: string): ContactKey[];
  /** Who a public key belongs to, if it's in the address book. */
  contactForKey(key: ContactKey | string): KeyMatch | null;
  /** Everyone who has at least one public key. */
  withKeys(): Contact[];
  /** The name to show for a contact. */
  nameOf(contact: Contact): string;
}

export function directory(store: ContactsStore): Directory {
  const byEmail = (email: string) => {
    const want = email.trim().toLowerCase();
    return store
      .list()
      .filter((c) =>
        c.emails.some((e) => e.value.trim().toLowerCase() === want),
      );
  };
  return {
    byEmail,
    keysFor(emailOrId, mediaType) {
      const byId = store.get(emailOrId);
      const people = byId ? [byId] : byEmail(emailOrId);
      const keys = people.flatMap((c) => c.keys);
      const wanted = mediaType
        ? keys.filter((k) => keyMediaType(k) === mediaType.toLowerCase())
        : keys;
      return [...wanted].sort((a, b) => Number(!!b.pref) - Number(!!a.pref));
    },
    contactForKey(key) {
      const want = keyBytes(key);
      for (const contact of store.list())
        for (const k of contact.keys)
          if (sameBytes(keyBytes(k), want)) return { contact, key: k };
      return null;
    },
    withKeys: () => store.list().filter((c) => c.keys.length > 0),
    nameOf: (c) => displayName(c),
  };
}

const shared = directory(contactsStore);
export const byEmail = shared.byEmail;
export const keysFor = shared.keysFor;
export const contactForKey = shared.contactForKey;
export const contactsWithKeys = shared.withKeys;
/** Called when the address book changes (edits, imports, another device). */
export const onContactsChanged = (listener: () => void) =>
  contactsStore.subscribe(() => listener());
