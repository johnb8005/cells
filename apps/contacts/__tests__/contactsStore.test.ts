import { describe, expect, test } from "bun:test";
import { memoryStorage } from "../../../test/zkTestbed";
import { emptyContact, type ContactData } from "../contact";
import { ContactsStore, STORAGE_KEY } from "../contactsStore";
import { directory, fingerprint, keyBytes } from "../directory";
import { parseVCards, serializeVCards } from "../vcard";

const person = (over: Partial<ContactData>): ContactData => ({
  ...emptyContact(),
  ...over,
});

const ADA_PGP = "data:application/pgp-keys;base64,bWFkZSB1cCBrZXk=";

describe("ContactsStore", () => {
  test("saves contacts sorted by family name and loads them back", () => {
    const storage = memoryStorage();
    const store = new ContactsStore(storage);
    store.create(
      person({
        name: "Grace Hopper",
        n: {
          family: "Hopper",
          given: "Grace",
          additional: "",
          prefix: "",
          suffix: "",
        },
      }),
    );
    const ada = store.create(
      person({
        name: "Ada Lovelace",
        n: {
          family: "Lovelace",
          given: "Ada",
          additional: "",
          prefix: "",
          suffix: "",
        },
      }),
    );
    store.create(person({ name: "Acme Corp" }));
    expect(ada.uid).toBe(ada.id);
    expect(store.list().map((c) => c.name)).toEqual([
      "Acme Corp",
      "Grace Hopper",
      "Ada Lovelace",
    ]);
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toHaveLength(3);
    expect(new ContactsStore(storage).get(ada.id)!.name).toBe("Ada Lovelace");
  });

  test("empty rows from the editor are dropped", () => {
    const store = new ContactsStore(memoryStorage());
    const c = store.create(
      person({
        name: "Bob",
        emails: [
          { value: " ", types: ["home"] },
          { value: "bob@x.example ", types: [] },
        ],
        keys: [{ value: "" }],
      }),
    );
    expect(c.emails).toEqual([{ value: "bob@x.example", types: [] }]);
    expect(c.keys).toEqual([]);
  });

  test("importing a file twice merges instead of doubling, and keeps keys added in Desk", () => {
    const store = new ContactsStore(memoryStorage());
    const vcf = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Ada Lovelace",
      "N:Lovelace;Ada;;;",
      "EMAIL;TYPE=INTERNET:ada@example.com",
      "END:VCARD",
    ].join("\r\n");
    expect(store.importContacts(parseVCards(vcf).contacts)).toEqual({
      added: 1,
      updated: 0,
    });
    const [ada] = store.list();
    store.update(ada!.id, { ...ada!, keys: [{ value: ADA_PGP }] });

    // The same export again (no UID, as Google writes it), with a new phone
    const again = vcf.replace("END:VCARD", "TEL;TYPE=CELL:+44 1\r\nEND:VCARD");
    expect(store.importContacts(parseVCards(again).contacts)).toEqual({
      added: 0,
      updated: 1,
    });
    const [merged] = store.list();
    expect(store.list()).toHaveLength(1);
    expect(merged!.id).toBe(ada!.id);
    expect(merged!.phones[0]!.value).toBe("+44 1");
    expect(merged!.keys).toEqual([{ value: ADA_PGP }]);

    // Someone else with the same name is someone else
    store.importContacts(
      parseVCards(vcf.replace("ada@example.com", "other@example.com")).contacts,
    );
    expect(store.list()).toHaveLength(2);
  });

  test("Desk's own export comes back as the same contacts", () => {
    const store = new ContactsStore(memoryStorage());
    store.create(
      person({ name: "Ada", keys: [{ value: ADA_PGP, label: "Desk" }] }),
    );
    const text = serializeVCards(store.list());
    const result = store.importContacts(parseVCards(text).contacts);
    expect(result).toEqual({ added: 0, updated: 1 });
    expect(store.list()[0]!.keys).toEqual([{ value: ADA_PGP, label: "Desk" }]);
  });
});

describe("directory", () => {
  const store = new ContactsStore(memoryStorage());
  const ada = store.create(
    person({
      name: "Ada Lovelace",
      emails: [{ value: "Ada@Example.com", types: ["home"] }],
      keys: [
        { value: "ssh-ed25519 AAAAC3Nza ada@laptop" },
        { value: ADA_PGP, pref: true },
      ],
    }),
  );
  store.create(
    person({
      name: "No Keys",
      emails: [{ value: "nk@example.com", types: [] }],
    }),
  );
  const dir = directory(store);

  test("finds a person's keys by email, preferred first", () => {
    expect(dir.keysFor("ada@example.com").map((k) => k.value)).toEqual([
      ADA_PGP,
      "ssh-ed25519 AAAAC3Nza ada@laptop",
    ]);
    expect(dir.keysFor(ada.id, "application/pgp-keys")).toHaveLength(1);
    expect(dir.keysFor("nk@example.com")).toEqual([]);
    expect(dir.keysFor("nobody@example.com")).toEqual([]);
  });

  test("finds who a key belongs to, whatever form it's written in", () => {
    // The same bytes as base64 in a data: URI or as text
    expect(
      dir.contactForKey(
        "data:text/plain;base64," + btoa("ssh-ed25519 AAAAC3Nza ada@laptop"),
      )?.contact.id,
    ).toBe(ada.id);
    expect(dir.contactForKey(ADA_PGP)?.contact.name).toBe("Ada Lovelace");
    expect(dir.contactForKey("ssh-ed25519 other")).toBeNull();
    expect(dir.withKeys().map((c) => c.name)).toEqual(["Ada Lovelace"]);
  });

  test("fingerprints", async () => {
    expect(new TextDecoder().decode(keyBytes(ADA_PGP))).toBe("made up key");
    const fp = await fingerprint(ADA_PGP);
    expect(fp).toMatch(/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/);
    expect(await fingerprint({ value: ADA_PGP })).toBe(fp);
  });
});
