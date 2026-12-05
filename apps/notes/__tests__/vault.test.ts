import { beforeEach, describe, expect, test } from "bun:test";
import { loadTree } from "@nexys/zk-store";
import { ZkLibrary } from "@desk/zk/zkLibrary";
import { memoryCacheStore } from "@desk/zk/zkCache";
import type { ZkSession } from "@desk/zk/zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import { NotesStore } from "../notesStore";
import { NOTES_LIBRARY, NotesVaultSync } from "../vault";

const bed = zkTestbed();
beforeEach(() => bed.reset());

/** Notes on one device: its own store, maybe signed in to a vault. */
function notesOn(session: ZkSession) {
  const store = new NotesStore(memoryStorage());
  const cacheStore = memoryCacheStore();
  const sync = new NotesVaultSync(store, {
    library: () => {
      const key = session.getUserKey();
      return key
        ? new ZkLibrary(key, NOTES_LIBRARY, {
            cacheStore,
            storage: memoryStorage(),
          })
        : null;
    },
    vaultId: () => session.getState().vaultId,
    storage: memoryStorage(),
    delay: 60_000,
  });
  const write = (title: string, body = "", at?: number) => {
    const note = store.create(at);
    store.update(note.id, { title, body }, at);
    return note.id;
  };
  return { store, sync, write };
}

const titles = (store: NotesStore) =>
  store
    .list()
    .map((n) => n.title)
    .sort();

describe("Notes in the vault", () => {
  test("without a vault, notes stay on the device", async () => {
    const { sync, write, store } = notesOn(bed.device());
    write("Offline", "still here");
    await sync.syncNow();
    expect(sync.getState().status).toBe("local");
    expect(titles(store)).toEqual(["Offline"]);
  });

  test("connecting sends the notes already written, as encrypted .md files", async () => {
    const phone = bed.device();
    const notes = notesOn(phone);
    notes.write("Shopping", "- milk\n- **eggs**", 1000);
    notes.write("Ideas", "secret plan");
    notes.store.create(); // a blank note isn't sent
    const phrase = await phone.create();
    await notes.sync.syncNow();
    expect(notes.sync.getState().status).toBe("synced");

    const tree = await loadTree(phone.getUserKey()!);
    const files = Object.values(tree.files);
    expect(files.map((f) => f.name).sort()).toEqual([
      "Ideas.md",
      "Shopping.md",
    ]);
    const folder = tree.folders![files[0]!.folder!]!;
    expect(folder.name).toBe("Notes");
    // When the note was written, not when it was first synced
    expect(files.find((f) => f.name === "Shopping.md")!.uploaded).toBe(1000);
    expect(bed.server.allBytes().some((b) => contains(b, "secret plan"))).toBe(
      false,
    );

    // Another device signed in to the same vault gets them
    const laptop = bed.device();
    await laptop.unlock(phrase);
    const other = notesOn(laptop);
    await other.sync.syncNow();
    expect(titles(other.store)).toEqual(["Ideas", "Shopping"]);
    const shopping = other.store.list().find((n) => n.title === "Shopping")!;
    expect(shopping.body).toBe("- milk\n- **eggs**");
    expect(shopping.createdAt).toBe(1000);
  });

  test("a note's vault file leads back to the note (opening it from Drawers)", async () => {
    const phone = bed.device();
    const notes = notesOn(phone);
    const id = notes.write("Trip", "pack light");
    await phone.create();
    await notes.sync.syncNow();
    const tree = await loadTree(phone.getUserKey()!);
    const [fileId] = Object.keys(tree.files);
    expect(notes.sync.noteForFile(fileId!)).toBe(id);
    expect(notes.sync.noteForFile("someone-else")).toBeNull();
  });

  test("edits and deletions reach the other device; notes from both are kept", async () => {
    const phone = bed.device();
    const phrase = await phone.create();
    const a = notesOn(phone);
    const id = a.write("Trip", "Rome");
    await a.sync.syncNow();

    const laptop = bed.device();
    await laptop.unlock(phrase);
    const b = notesOn(laptop);
    b.write("Laptop note", "from the laptop");
    await b.sync.syncNow();
    expect(titles(b.store)).toEqual(["Laptop note", "Trip"]);

    // Edited on the laptop, renamed: the phone gets the new text
    b.store.update(id, { title: "Trip 2027", body: "Rome, *Paris*" });
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(a.store.get(id)).toMatchObject({
      title: "Trip 2027",
      body: "Rome, *Paris*",
    });
    expect(titles(a.store)).toEqual(["Laptop note", "Trip 2027"]);
    const names = Object.values((await loadTree(phone.getUserKey()!)).files)
      .map((f) => f.name)
      .sort();
    expect(names).toEqual(["Laptop note.md", "Trip 2027.md"]);

    // Deleted on the phone: gone from the vault and the laptop
    a.store.delete(id);
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(titles(b.store)).toEqual(["Laptop note"]);
    expect(
      Object.values((await loadTree(phone.getUserKey()!)).files).map(
        (f) => f.name,
      ),
    ).toEqual(["Laptop note.md"]);
  });

  test("the newer edit wins when both devices changed a note", async () => {
    const phone = bed.device();
    const phrase = await phone.create();
    const a = notesOn(phone);
    const id = a.write("Plan", "v1");
    await a.sync.syncNow();
    const laptop = bed.device();
    await laptop.unlock(phrase);
    const b = notesOn(laptop);
    await b.sync.syncNow();

    a.store.update(id, { body: "older, from the phone" }, Date.now() - 60_000);
    b.store.update(id, { body: "newer, from the laptop" });
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(a.store.get(id)!.body).toBe("newer, from the laptop");
  });

  test("changes made while locked wait, and go out on unlock", async () => {
    const phone = bed.device(memoryStorage());
    const phrase = await phone.create();
    const a = notesOn(phone);
    const id = a.write("Draft", "one");
    await a.sync.syncNow();

    phone.lock();
    a.store.update(id, { body: "two" });
    a.sync.changed();
    expect(a.sync.getState().status).toBe("pending");
    expect(a.store.get(id)!.body).toBe("two"); // still on the device

    await phone.unlock(phrase);
    await a.sync.syncNow();
    expect(a.sync.getState().status).toBe("synced");

    const laptop = bed.device();
    await laptop.unlock(phrase);
    const b = notesOn(laptop);
    await b.sync.syncNow();
    expect(b.store.get(id)!.body).toBe("two");
  });

  test("other Markdown files in the vault aren't notes", async () => {
    const phone = bed.device();
    await phone.create();
    const lib = new ZkLibrary(phone.getUserKey()!, NOTES_LIBRARY, {
      cacheStore: memoryCacheStore(),
      storage: memoryStorage(),
    });
    await lib.save({
      docId: "readme",
      name: "README.md",
      data: new Blob(["# Readme"]),
    });
    const a = notesOn(phone);
    await a.sync.syncNow();
    expect(a.store.list()).toEqual([]);
  });
});
