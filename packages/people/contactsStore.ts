// The contacts on screen. The address book itself lives in the vault as
// Contacts/Contacts.vcf (see vault.ts); this device keeps a copy in
// localStorage, like Calendar does, so it opens fast and offline changes
// survive a reload until they reach the vault.
import {
  displayName,
  sortKey,
  type Address,
  type Contact,
  type ContactData,
  type ContactKey,
  type Typed,
} from "./contact";
import type { ParsedContact } from "./vcard";

export const STORAGE_KEY = "desk-contacts";

/** "user" for edits and imports, "load" when the vault copy was read in. */
export type ChangeSource = "user" | "load";
type Listener = (source: ChangeSource) => void;

export function newUid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

export interface ImportResult {
  added: number;
  updated: number;
}

const norm = (s: string) => s.trim().toLowerCase();
const digits = (s: string) => s.replace(/[^\d+]/g, "").replace(/^00/, "+");

const typedKey = (kind: "email" | "phone" | "url") => (t: Typed) =>
  kind === "phone" ? digits(t.value) : norm(t.value);
const addressKey = (a: Address) =>
  norm([a.street, a.locality, a.postalCode, a.country].join("|"));
const keyKey = (k: ContactKey) => k.value.replace(/\s+/g, "");

/** The file's entries first, then what only this device had. */
function union<T>(file: T[], mine: T[], key: (t: T) => string): T[] {
  const seen = new Set(file.map(key));
  return [...file, ...mine.filter((t) => !seen.has(key(t)))];
}

/**
 * Merges a contact from a file into one already here. The file's values win
 * where it has one; nothing already here is lost (a Google export without
 * the public keys added in Desk keeps the keys).
 */
export function mergeContact(mine: Contact, file: ParsedContact): ContactData {
  const pick = (a: string, b: string) => (a.trim() ? a : b);
  return {
    uid: mine.uid,
    name: pick(file.name, mine.name),
    n: {
      family: pick(file.n.family, mine.n.family),
      given: pick(file.n.given, mine.n.given),
      additional: pick(file.n.additional, mine.n.additional),
      prefix: pick(file.n.prefix, mine.n.prefix),
      suffix: pick(file.n.suffix, mine.n.suffix),
    },
    nickname: pick(file.nickname, mine.nickname),
    org: pick(file.org, mine.org),
    department: pick(file.department, mine.department),
    title: pick(file.title, mine.title),
    emails: union(file.emails, mine.emails, typedKey("email")),
    phones: union(file.phones, mine.phones, typedKey("phone")),
    addresses: union(file.addresses, mine.addresses, addressKey),
    urls: union(file.urls, mine.urls, typedKey("url")),
    birthday: pick(file.birthday, mine.birthday),
    note: pick(file.note, mine.note),
    photo: pick(file.photo, mine.photo),
    keys: union(file.keys, mine.keys, keyKey),
    categories: [...new Set([...file.categories, ...mine.categories])],
    extra: [...new Set([...mine.extra, ...file.extra])],
  };
}

/** The same person: same UID, or same name and a shared email or phone. */
export function samePerson(a: ContactData, b: ContactData): boolean {
  if (a.uid && b.uid) return a.uid === b.uid;
  if (norm(displayName(a)) !== norm(displayName(b))) return false;
  const emails = new Set(a.emails.map(typedKey("email")));
  const phones = new Set(a.phones.map(typedKey("phone")));
  if (!emails.size && !phones.size && !b.emails.length && !b.phones.length)
    return true;
  return (
    b.emails.some((e) => emails.has(typedKey("email")(e))) ||
    b.phones.some((p) => phones.has(typedKey("phone")(p)))
  );
}

export const byName = (a: Contact, b: Contact) =>
  sortKey(a).localeCompare(sortKey(b));

export class ContactsStore {
  private contacts: Contact[];
  private listeners = new Set<Listener>();

  constructor(
    private storage: Storage | undefined = typeof localStorage !== "undefined"
      ? localStorage
      : undefined,
  ) {
    this.contacts = this.load();
    // Another Desk app open in this browser (Contacts, Mail, Messages)
    // changed the address book: show its copy here too
    if (
      typeof window !== "undefined" &&
      typeof window.addEventListener === "function" &&
      storage === (globalThis as { localStorage?: Storage }).localStorage
    )
      window.addEventListener("storage", (e) => {
        if (e.key !== STORAGE_KEY || e.storageArea !== this.storage) return;
        this.contacts = this.load();
        this.listeners.forEach((listener) => listener("load"));
      });
  }

  private load(): Contact[] {
    try {
      const stored = this.storage?.getItem(STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed.sort(byName) : [];
    } catch (e) {
      console.error("Failed to load contacts:", e);
      return [];
    }
  }

  private save(source: ChangeSource = "user"): void {
    this.contacts = [...this.contacts].sort(byName);
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.contacts));
    } catch (e) {
      console.error("Failed to save contacts:", e);
    }
    this.listeners.forEach((listener) => listener(source));
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Every contact, sorted; a new array after each change. */
  list = (): Contact[] => this.contacts;

  get(id: string): Contact | undefined {
    return this.contacts.find((c) => c.id === id);
  }

  create(data: ContactData, now = Date.now()): Contact {
    const uid = data.uid || newUid();
    const contact: Contact = {
      ...clean(data),
      uid,
      id: uid,
      createdAt: now,
      updatedAt: now,
    };
    this.contacts.push(contact);
    this.save();
    return contact;
  }

  update(id: string, data: ContactData, now = Date.now()): void {
    const i = this.contacts.findIndex((c) => c.id === id);
    if (i < 0) return;
    const old = this.contacts[i]!;
    this.contacts[i] = {
      ...clean(data),
      uid: old.uid,
      id: old.id,
      createdAt: old.createdAt,
      updatedAt: now,
    };
    this.save();
  }

  delete(id: string): void {
    this.contacts = this.contacts.filter((c) => c.id !== id);
    this.save();
  }

  /**
   * Adds the contacts of a .vcf file. One already here (same UID, or same
   * name and a shared email or phone) is merged with the file's copy, so
   * importing a file twice doesn't double anyone.
   */
  importContacts(imported: ParsedContact[], now = Date.now()): ImportResult {
    const result: ImportResult = { added: 0, updated: 0 };
    for (const item of imported) {
      const i = this.contacts.findIndex((c) => samePerson(c, item));
      if (i >= 0) {
        const mine = this.contacts[i]!;
        this.contacts[i] = {
          ...mergeContact(mine, item),
          id: mine.id,
          createdAt: mine.createdAt,
          updatedAt: now,
        };
        result.updated++;
      } else {
        const uid = item.uid || newUid();
        const { createdAt, updatedAt, ...data } = item;
        this.contacts.push({
          ...clean(data),
          uid,
          id: uid,
          createdAt: createdAt ?? updatedAt ?? now,
          updatedAt: updatedAt ?? now,
        });
        result.added++;
      }
    }
    if (imported.length) this.save();
    return result;
  }

  /** Replaces every contact with the vault's copy (not a change to save). */
  replaceAll(imported: ParsedContact[], now = Date.now()): void {
    const byUid = new Map<string, Contact>();
    for (const item of imported) {
      const uid = item.uid || newUid();
      const { createdAt, updatedAt, ...data } = item;
      const known = this.get(uid);
      byUid.set(uid, {
        ...data,
        uid,
        id: uid,
        createdAt: known?.createdAt ?? createdAt ?? updatedAt ?? now,
        updatedAt: updatedAt ?? now,
      });
    }
    this.contacts = [...byUid.values()];
    this.save("load");
  }
}

/** Drops empty rows the editor leaves behind. */
function clean(data: ContactData): ContactData {
  const typed = (list: Typed[]) =>
    list.map((t) => ({ ...t, value: t.value.trim() })).filter((t) => t.value);
  return {
    ...data,
    name: data.name.trim(),
    emails: typed(data.emails),
    phones: typed(data.phones),
    urls: typed(data.urls),
    addresses: data.addresses.filter((a) =>
      [
        a.poBox,
        a.extended,
        a.street,
        a.locality,
        a.region,
        a.postalCode,
        a.country,
      ].some((s) => s.trim()),
    ),
    keys: data.keys
      .map((k) => ({ ...k, value: k.value.trim() }))
      .filter((k) => k.value),
    categories: data.categories.map((c) => c.trim()).filter(Boolean),
  };
}

export const contactsStore = new ContactsStore();
