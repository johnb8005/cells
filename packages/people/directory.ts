// Looking people up by their public key, for the other Desk apps (Messages,
// Mail, sharing). Contacts keeps each person's keys as vCard KEY properties;
// this is the read side:
//
//   import { keysFor, contactForKey } from "@desk/people/directory";
//   keysFor("ada@example.com")       // Ada's public keys
//   contactForKey(someonesKey)       // who a key belongs to, if anyone
//
// It reads the address book on this device (the copy of the vault's
// Contacts.vcf that Contacts keeps), so it works offline and answers
// immediately. It's empty until Contacts has opened the vault on this device.
import {
  displayName,
  emptyContact,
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
    try {
      if (m[1]) {
        const bin = atob(m[2]!.replace(/\s+/g, ""));
        return Uint8Array.from(bin, (c) => c.charCodeAt(0));
      }
      return new TextEncoder().encode(decodeURIComponent(m[2]!));
    } catch {
      // Not valid base64 or percent-encoding: compare it as text
    }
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
  /** The contact with this email address, if there is one. */
  forEmail(email: string): Contact | null;
  /**
   * Contacts matching what's typed (name, nickname, company or email), best
   * first: for autocomplete and pickers. An empty query lists everyone.
   */
  search(query: string, limit?: number): Contact[];
  /**
   * Add someone met in another app (a mail sender, a chat participant).
   * Joins the contact who already has this email or key, or has exactly this
   * name; otherwise makes a new one. Returns the contact.
   */
  save(person: NewPerson): Contact;
}

export interface NewPerson {
  name: string;
  email?: string;
  key?: ContactKey;
}

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export function directory(store: ContactsStore): Directory {
  const byEmail = (email: string) => {
    const want = email.trim().toLowerCase();
    return store
      .list()
      .filter((c) =>
        c.emails.some((e) => e.value.trim().toLowerCase() === want),
      );
  };
  const contactForKey = (key: ContactKey | string): KeyMatch | null => {
    const want = keyBytes(key);
    for (const contact of store.list())
      for (const k of contact.keys)
        if (sameBytes(keyBytes(k), want)) return { contact, key: k };
    return null;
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
    contactForKey,
    withKeys: () => store.list().filter((c) => c.keys.length > 0),
    nameOf: (c) => displayName(c),
    forEmail: (email) => byEmail(email)[0] ?? null,
    search(query, limit = 8) {
      const q = fold(query);
      const scored: { c: Contact; score: number }[] = [];
      for (const c of store.list()) {
        if (!q) {
          scored.push({ c, score: 0 });
          continue;
        }
        const name = fold(displayName(c));
        const words = name.split(/\s+/);
        const emails = c.emails.map((e) => fold(e.value));
        let score = -1;
        if (name.startsWith(q)) score = 4;
        else if (words.some((w) => w.startsWith(q))) score = 3;
        else if (emails.some((e) => e.startsWith(q))) score = 2;
        else if (
          name.includes(q) ||
          fold(c.nickname).startsWith(q) ||
          fold(c.org).startsWith(q) ||
          emails.some((e) => e.includes(q))
        )
          score = 1;
        if (score >= 0) scored.push({ c, score });
      }
      return scored
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.c);
    },
    save(person) {
      const email = person.email?.trim();
      const name = person.name.trim();
      const existing =
        (email && byEmail(email)[0]) ||
        (person.key && contactForKey(person.key)?.contact) ||
        (name &&
          store.list().find((c) => fold(displayName(c)) === fold(name))) ||
        null;
      if (existing) {
        const hasEmail =
          !email ||
          existing.emails.some(
            (e) => e.value.trim().toLowerCase() === email.toLowerCase(),
          );
        const hasKey =
          !person.key ||
          existing.keys.some((k) =>
            sameBytes(keyBytes(k), keyBytes(person.key!)),
          );
        if (hasEmail && hasKey) return existing;
        const { id: _id, createdAt: _c, updatedAt: _u, ...data } = existing;
        store.update(existing.id, {
          ...data,
          emails: hasEmail
            ? data.emails
            : [...data.emails, { value: email!, types: [] }],
          keys: hasKey ? data.keys : [...data.keys, person.key!],
        });
        return store.get(existing.id)!;
      }
      return store.create({
        ...emptyContact(),
        name: name || email || "",
        emails: email ? [{ value: email, types: [] }] : [],
        keys: person.key ? [person.key] : [],
      });
    },
  };
}

const shared = directory(contactsStore);
export const byEmail = shared.byEmail;
export const keysFor = shared.keysFor;
export const contactForKey = shared.contactForKey;
export const contactsWithKeys = shared.withKeys;
export const contactForEmail = shared.forEmail;
export const searchContacts = shared.search;
export const saveToContacts = shared.save;
/** Called when the address book changes (edits, imports, another device). */
export const onContactsChanged = (listener: () => void) =>
  contactsStore.subscribe(() => listener());
