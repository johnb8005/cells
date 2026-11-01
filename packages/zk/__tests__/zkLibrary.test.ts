import { test, expect, describe, beforeEach } from "bun:test";
import { loadTree, putBlob, updateTree } from "@nexys/zk-store";
import { ZkLibrary, type LibraryOptions } from "../zkLibrary";
import { VaultDocSync } from "../zkDocSync";
import { memoryCacheStore, type ZkCacheStore } from "../zkCache";
import { fileBlobId, sealBody } from "../zkTree";
import type { ZkSession } from "../zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";

const bed = zkTestbed();
beforeEach(() => bed.reset());

const CELLS: LibraryOptions = {
  folderName: "Cells",
  extensions: [".xlsx", ".csv"],
};

const libraryOn = (
  session: ZkSession,
  cacheStore: ZkCacheStore = memoryCacheStore(),
) =>
  new ZkLibrary(session.getUserKey()!, CELLS, {
    offline: session.getState().offline,
    cacheStore,
  });

const xlsx = (text: string) => new Blob([text], { type: "application/x-test" });
const read = async (lib: ZkLibrary, id: string) =>
  new TextDecoder().decode((await lib.open(id))!.data);

describe("An app's documents in the vault", () => {
  test("saving puts the document in the app's folder, encrypted, and another device opens it", async () => {
    const a = bed.device();
    const phrase = await a.create();
    const lib = libraryOn(a);
    const doc = await lib.save({
      docId: "wb1",
      name: "Budget.xlsx",
      data: xlsx("v1 secret"),
    });
    expect(doc).toMatchObject({ docId: "wb1", name: "Budget.xlsx" });

    const tree = await loadTree(a.getUserKey()!);
    const folder = tree.files[doc.id]!.folder!;
    expect(tree.folders![folder]).toMatchObject({
      name: "Cells",
      parent: null,
    });
    // The server never sees the content
    expect(bed.server.allBytes().some((b) => contains(b, "v1 secret"))).toBe(
      false,
    );

    const b = bed.device();
    await b.unlock(phrase);
    const other = libraryOn(b);
    expect((await other.list()).map((d) => d.name)).toEqual(["Budget.xlsx"]);
    expect(await read(other, doc.id)).toBe("v1 secret");
  });

  test("saving again replaces the same file, on any device, and drops the old body", async () => {
    const a = bed.device();
    await a.create();
    const lib = libraryOn(a);
    const first = await lib.save({
      docId: "wb1",
      name: "Budget.xlsx",
      data: xlsx("v1"),
    });
    const second = await lib.save({
      docId: "wb1",
      name: "Budget 2026.xlsx",
      data: xlsx("v2"),
    });
    expect(second.id).not.toBe(first.id);

    const docs = await lib.list();
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      id: second.id,
      docId: "wb1",
      name: "Budget 2026.xlsx",
    });
    expect(await read(lib, second.id)).toBe("v2");
    await Bun.sleep(0);
    expect(bed.server.blobIds()).not.toContain(fileBlobId(first.id));
    // Still in the same folder
    const tree = await loadTree(a.getUserKey()!);
    expect(Object.keys(tree.folders!)).toHaveLength(1);
  });

  test("a file uploaded elsewhere is listed, and saving it keeps its folder", async () => {
    const a = bed.device();
    await a.create();
    const key = a.getUserKey()!;
    // As Drawers or zk.nexys.io would upload it, with no docId
    const { ciphertext, wrappedFileKey } = await sealBody(
      xlsx("from drawers"),
      key,
    );
    await putBlob(fileBlobId("f1"), ciphertext);
    await updateTree(key, (t) => {
      t.folders = { work: { name: "Work", parent: null, created: 1 } };
      t.files.f1 = {
        name: "Plan.xlsx",
        size: 12,
        uploaded: 1,
        wrappedFileKey,
        folder: "work",
      };
      t.files.f2 = { name: "notes.txt", size: 1, uploaded: 1, wrappedFileKey };
    });

    const lib = libraryOn(a);
    const docs = await lib.list();
    // Only files Cells opens
    expect(docs.map((d) => [d.name, d.docId])).toEqual([["Plan.xlsx", "f1"]]);
    expect(await read(lib, "f1")).toBe("from drawers");

    const saved = await lib.save({
      docId: "f1",
      name: "Plan.xlsx",
      data: xlsx("edited"),
    });
    const tree = await loadTree(key);
    expect(tree.files.f1).toBeUndefined();
    expect(tree.files[saved.id]!.folder).toBe("work");
    expect(await read(lib, saved.id)).toBe("edited");
  });

  test("a new document doesn't take the name of another one", async () => {
    const a = bed.device();
    await a.create();
    const lib = libraryOn(a);
    await lib.save({ docId: "wb1", name: "Budget.xlsx", data: xlsx("1") });
    const other = await lib.save({
      docId: "wb2",
      name: "Budget.xlsx",
      data: xlsx("2"),
    });
    expect(other.name).toBe("Budget (2).xlsx");
  });

  test("offline: the list and documents opened before still open; saving waits", async () => {
    const local = memoryStorage();
    const a = bed.device(local);
    await a.create(true);
    const cache = memoryCacheStore();
    const lib = libraryOn(a, cache);
    const doc = await lib.save({
      docId: "wb1",
      name: "Budget.xlsx",
      data: xlsx("cached"),
    });

    bed.server.offline = true;
    const reopened = bed.device(local, memoryStorage());
    expect(await reopened.restore()).toBe(true);
    const offline = libraryOn(reopened, cache);
    expect((await offline.list()).map((d) => d.name)).toEqual(["Budget.xlsx"]);
    expect(offline.isOffline()).toBe(true);
    expect(await read(offline, doc.id)).toBe("cached");
    await expect(
      offline.save({ docId: "wb1", name: "Budget.xlsx", data: xlsx("x") }),
    ).rejects.toThrow(/offline/);
  });

  test("deleting removes the file and its body", async () => {
    const a = bed.device();
    await a.create();
    const lib = libraryOn(a);
    const doc = await lib.save({
      docId: "wb1",
      name: "Budget.xlsx",
      data: xlsx("1"),
    });
    await lib.remove(doc.id);
    expect(await lib.list()).toEqual([]);
    expect(bed.server.blobIds()).not.toContain(fileBlobId(doc.id));
  });
});

describe("Keeping the open document in step with the vault", () => {
  async function setup() {
    const a = bed.device();
    await a.create();
    const lib = libraryOn(a);
    let locked = false;
    let content = "v1";
    let docId = "wb1";
    const storage = memoryStorage();
    const make = () =>
      new VaultDocSync({
        app: "test",
        ...CELLS,
        docId: () => docId,
        serialize: async () => ({ name: "Budget.xlsx", data: xlsx(content) }),
        delay: 5,
        storage,
        library: () => (locked ? null : lib),
      });
    return {
      lib,
      sync: make(),
      make,
      setContent: (c: string) => (content = c),
      setDocId: (id: string) => (docId = id),
      setLocked: (l: boolean) => (locked = l),
    };
  }

  /** Until the debounced save has run (or given up waiting). */
  const until = async (ok: () => boolean | Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await ok()); i++) await Bun.sleep(10);
  };
  const wait = () => Bun.sleep(40);

  test("changes stay local until the first save, then follow automatically", async () => {
    const { lib, sync, setContent } = await setup();
    sync.changed();
    await wait();
    expect(await lib.list()).toEqual([]);
    expect(sync.getState().status).toBe("local");

    await sync.saveNow();
    expect(sync.getState()).toMatchObject({
      status: "saved",
      name: "Budget.xlsx",
    });
    const [doc] = await lib.list();
    expect(await read(lib, doc!.id)).toBe("v1");

    setContent("v2");
    sync.changed();
    await until(async () => (await lib.list())[0]?.id !== doc!.id);
    const docs = await lib.list();
    expect(docs).toHaveLength(1);
    expect(await read(lib, docs[0]!.id)).toBe("v2");
    expect(sync.getState().fileId).toBe(docs[0]!.id);
  });

  test("loading a document isn't an edit to save back", async () => {
    const { lib, sync } = await setup();
    const doc = await lib.save({
      docId: "wb1",
      name: "Budget.xlsx",
      data: xlsx("v1"),
    });
    sync.opened(doc);
    sync.changed(doc.updatedAt);
    await wait();
    expect((await lib.list())[0]!.id).toBe(doc.id);
  });

  test("changes made while locked wait, also across reloads, and go out after unlocking", async () => {
    const { lib, sync, make, setContent, setLocked } = await setup();
    await sync.saveNow();
    setLocked(true);
    setContent("while locked");
    sync.changed();
    await until(() => sync.getState().status === "pending");
    expect(sync.getState().status).toBe("pending");
    expect(sync.getState().message).toMatch(/locked/);

    // The page reloads, then the vault is unlocked
    const reloaded = make();
    setLocked(false);
    reloaded.resume();
    await until(() => reloaded.getState().status === "saved");
    expect(reloaded.getState().status).toBe("saved");
    expect(await read(lib, (await lib.list())[0]!.id)).toBe("while locked");
  });

  test("a deleted vault file unlinks the document", async () => {
    const { lib, sync } = await setup();
    const doc = (await sync.saveNow())!;
    await lib.remove(doc.id);
    sync.removed(doc.id);
    expect(sync.getState().status).toBe("local");
    expect(sync.isLinked()).toBe(false);
  });

  test("the first save can't happen while locked", async () => {
    const { sync, setLocked } = await setup();
    setLocked(true);
    await expect(sync.saveNow()).rejects.toThrow(/locked/);
    expect(sync.getState().status).toBe("local");
  });
});
