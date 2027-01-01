import { beforeEach, describe, expect, test } from "bun:test";
import { ZkLibrary } from "@desk/zk/zkLibrary";
import { memoryCacheStore } from "@desk/zk/zkCache";
import type { ZkSession } from "@desk/zk/zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import { emptyContact } from "../contact";
import { ContactsStore } from "../contactsStore";
import { CONTACTS_LIBRARY, contactsVault } from "../vault";

const bed = zkTestbed();
beforeEach(() => bed.reset());

/** Contacts on one device: its own store, signed in to a vault. */
function contactsOn(session: ZkSession) {
  const store = new ContactsStore(memoryStorage());
  const cacheStore = memoryCacheStore();
  const vault = contactsVault(store, {
    library: () => {
      const key = session.getUserKey();
      return key
        ? new ZkLibrary(key, CONTACTS_LIBRARY, {
            cacheStore,
            storage: memoryStorage(),
          })
        : null;
    },
    storage: memoryStorage(),
    delay: 0,
  });
  return { store, vault };
}

describe("Contacts in the vault", () => {
  test("a locked vault loads nothing", async () => {
    const { vault } = contactsOn(bed.device());
    expect(await vault.load()).toBe("locked");
  });

  test("contacts and their keys reach another device, encrypted", async () => {
    const laptop = bed.device();
    const phrase = await laptop.create();
    const a = contactsOn(laptop);
    expect(await a.vault.load()).toBe("created");

    const sam = a.store.create({
      ...emptyContact(),
      name: "Secret Sam",
      emails: [{ value: "sam@example.com", types: ["work"] }],
      keys: [{ value: "ssh-ed25519 AAAAsam sam@phone", label: "Desk" }],
    });
    await new Promise((r) => setTimeout(r, 20));
    await a.vault.sync.saveNow();
    expect(a.vault.sync.getState().status).toBe("saved");

    for (const blob of bed.server.allBytes())
      expect(contains(blob, "Secret Sam")).toBe(false);

    const phone = bed.device();
    await phone.unlock(phrase);
    const b = contactsOn(phone);
    expect(await b.vault.load()).toBe("loaded");
    const [got] = b.store.list();
    expect(got!.id).toBe(sam.id);
    expect(got!.name).toBe("Secret Sam");
    expect(got!.keys).toEqual([
      { value: "ssh-ed25519 AAAAsam sam@phone", label: "Desk" },
    ]);

    b.store.delete(got!.id);
    await b.vault.sync.saveNow();
    expect(await a.vault.load()).toBe("loaded");
    expect(a.store.list()).toHaveLength(0);
  });

  test("loading while a change is being saved keeps the change", async () => {
    const laptop = bed.device();
    await laptop.create();
    const a = contactsOn(laptop);
    expect(await a.vault.load()).toBe("created");
    // Hold the server so the save stays in flight while the load comes in
    let release!: () => void;
    bed.server.hold = new Promise((r) => (release = r));
    a.store.create({ ...emptyContact(), name: "Robin" });
    for (let i = 0; i < 100 && a.vault.sync.getState().status !== "saving"; i++)
      await new Promise((r) => setTimeout(r, 0));
    expect(a.vault.sync.getState().status).toBe("saving");
    const loading = a.vault.load();
    bed.server.hold = null;
    release();
    await loading;
    expect(a.store.list().map((c) => c.name)).toEqual(["Robin"]);
  });
});
