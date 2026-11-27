// Contacts for Mail and Messages: lookups, adding people, and Desk keys
import { describe, expect, test } from "bun:test";
import { memoryStorage } from "../../../test/zkTestbed";
import { emptyContact, type ContactData } from "../contact";
import { ContactsStore } from "../contactsStore";
import { directory } from "../directory";
import {
  deskContactKey,
  identityFromJwk,
  isDeskKey,
  newIdentityKeys,
  verifySignature,
} from "../identity";
import { parseVCards, serializeVCards } from "../vcard";

const person = (over: Partial<ContactData>): ContactData => ({
  ...emptyContact(),
  ...over,
});

function book() {
  const store = new ContactsStore(memoryStorage());
  store.create(
    person({
      name: "Ada Lovelace",
      emails: [{ value: "Ada@Example.com", types: ["work"] }],
    }),
  );
  store.create(
    person({
      name: "Grace Hopper",
      org: "Navy",
      emails: [{ value: "grace@navy.mil", types: [] }],
    }),
  );
  store.create(person({ name: "Élodie Durand" }));
  return { store, dir: directory(store) };
}

describe("directory lookups", () => {
  test("finds a contact by email in any case", () => {
    const { dir } = book();
    expect(dir.forEmail("ada@example.COM")?.name).toBe("Ada Lovelace");
    expect(dir.forEmail("nobody@example.com")).toBeNull();
  });

  test("search ranks name starts first and ignores accents", () => {
    const { dir } = book();
    expect(dir.search("gr").map((c) => c.name)).toEqual(["Grace Hopper"]);
    expect(dir.search("hop")[0]?.name).toBe("Grace Hopper");
    expect(dir.search("navy.mil")[0]?.name).toBe("Grace Hopper");
    expect(dir.search("elo")[0]?.name).toBe("Élodie Durand");
    expect(dir.search("").length).toBe(3);
    expect(dir.search("zzz")).toEqual([]);
  });
});

describe("adding someone from another app", () => {
  test("a new sender becomes a new contact", () => {
    const { store, dir } = book();
    const c = dir.save({ name: "Sam Ray", email: "sam@example.com" });
    expect(c.name).toBe("Sam Ray");
    expect(store.list()).toHaveLength(4);
    expect(dir.forEmail("sam@example.com")?.id).toBe(c.id);
  });

  test("an address with no name is named after the address", () => {
    const { dir } = book();
    expect(dir.save({ name: "", email: "x@y.io" }).name).toBe("x@y.io");
  });

  test("a known email is not added twice", () => {
    const { store, dir } = book();
    const c = dir.save({ name: "A. Lovelace", email: "ada@example.com" });
    expect(c.name).toBe("Ada Lovelace");
    expect(store.list()).toHaveLength(3);
  });

  test("the same name gets the new email or key added", async () => {
    const { store, dir } = book();
    const keys = await newIdentityKeys();
    const id = await identityFromJwk(keys);
    const c = dir.save({
      name: "Grace Hopper",
      email: "grace@example.com",
      key: deskContactKey(id.publicKey),
    });
    expect(store.list()).toHaveLength(3);
    expect(c.emails.map((e) => e.value)).toEqual([
      "grace@navy.mil",
      "grace@example.com",
    ]);
    expect(dir.contactForKey(id.publicKey)?.contact.id).toBe(c.id);
  });
});

describe("Desk keys", () => {
  test("sign and verify; another key or text fails", async () => {
    const a = await identityFromJwk(await newIdentityKeys());
    const b = await identityFromJwk(await newIdentityKeys());
    const sig = await a.sign("hello");
    expect(await verifySignature(a.publicKey, sig, "hello")).toBe(true);
    expect(await verifySignature(a.publicKey, sig, "hellO")).toBe(false);
    expect(await verifySignature(b.publicKey, sig, "hello")).toBe(false);
    expect(await verifySignature("not a key", sig, "hello")).toBe(false);
    expect(await verifySignature(a.publicKey, "@@", "hello")).toBe(false);
  });

  test("the same key pair always gives the same public key value", async () => {
    const keys = await newIdentityKeys();
    const one = await identityFromJwk(keys);
    const two = await identityFromJwk(JSON.parse(JSON.stringify(keys)));
    expect(one.publicKey).toBe(two.publicKey);
    expect(isDeskKey(one.publicKey)).toBe(true);
    expect(isDeskKey("ssh-ed25519 AAAA")).toBe(false);
  });

  test("survives a vCard 3.0 and 4.0 round trip and is found by key", async () => {
    const id = await identityFromJwk(await newIdentityKeys());
    const store = new ContactsStore(memoryStorage());
    store.create(person({ name: "Sam", keys: [deskContactKey(id.publicKey)] }));
    for (const version of ["3.0", "4.0"] as const) {
      const text = serializeVCards(store.list(), { version });
      const again = new ContactsStore(memoryStorage());
      again.importContacts(parseVCards(text).contacts);
      const match = directory(again).contactForKey(id.publicKey);
      expect(match?.contact.name).toBe("Sam");
      expect(isDeskKey(match!.key)).toBe(true);
    }
  });
});
