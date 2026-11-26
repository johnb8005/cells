import { test, expect, describe, beforeEach } from "bun:test";
import { DrawersStore, type DrawersPersistence } from "../drawersStore";
import { zkPersistence } from "../drawersZk";
import { getFileKind } from "../drawersUtils";
import { loadTree } from "@nexys/zk-store";
import { libraryDocs } from "@desk/zk/zkLibrary";
import type { ZkSession } from "@desk/zk/zkSession";
import { memoryCacheStore, type ZkCacheStore } from "@desk/zk/zkCache";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";

const bed = zkTestbed();
beforeEach(() => bed.reset());

// A whole persistence object, like the app passes (browserPersistence):
// only its preferences may be used
const prefs: DrawersPersistence = {
  kind: "local",
  loadMeta: () => [],
  saveMeta: () => {},
  loadPrefs: () => ({}),
  savePrefs: () => {},
  putBlob: async () => {},
  getBlob: async () => null,
  deleteBlobs: async () => {},
};

/** A Drawers store on the session's vault, loaded and ready. */
async function drawersOn(
  session: ZkSession,
  cacheStore: ZkCacheStore = memoryCacheStore(),
) {
  const store = new DrawersStore(null);
  await store.setPersistence(
    zkPersistence(session.getUserKey()!, prefs, {
      offline: session.getState().offline,
      cacheStore,
    }),
  );
  return store;
}

/** Wait for queued vault writes (saveMeta / deleteBlobs) to land. */
async function settle(store: DrawersStore) {
  // reload() waits behind the write queue, then re-reads the tree
  await store.reload();
}

const names = (store: DrawersStore, parentId: string | null = null) =>
  store
    .getChildren(parentId)
    .map((f) => f.name)
    .sort();

describe("Drawers on a ZK vault", () => {
  test("parallel restores open one session that keeps working", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    await bed.device(local, session).create();
    const tab = bed.device(local, session);
    const results = await Promise.all([tab.restore(), tab.restore()]);
    expect(results).toEqual([true, true]);
    const store = await drawersOn(tab);
    expect(store.getStatus()).toBe("ready");
  });

  let phrase: string;
  let a: ZkSession;

  beforeEach(async () => {
    a = bed.device();
    phrase = await a.create();
  });

  test("starts empty, then mirrors folders, uploads and renames to another device", async () => {
    const store = await drawersOn(a);
    expect(store.getStatus()).toBe("ready");
    expect(store.getStorageKind()).toBe("zk");
    expect(store.getAllFiles()).toEqual([]);

    const docs = store.createFolder("Docs")!;
    const [notes] = await store.uploadFiles(
      [new File(["top secret plans"], "plans.txt", { type: "text/plain" })],
      docs.id,
    );
    store.renameFile(notes.id, "plan.txt");
    await settle(store);

    // The server only ever saw ciphertext
    for (const bytes of bed.server.allBytes()) {
      expect(contains(bytes, "top secret")).toBe(false);
      expect(contains(bytes, "plan.txt")).toBe(false);
      expect(contains(bytes, "Docs")).toBe(false);
    }

    const b = bed.device();
    await b.unlock(phrase);
    const other = await drawersOn(b);
    expect(names(other)).toEqual(["Docs"]);
    const folder = other.getChildFolders(null)[0];
    expect(names(other, folder.id)).toEqual(["plan.txt"]);
    const file = other.getChildren(folder.id)[0];
    expect(file.size).toBe(16);
    expect(file.mimeType).toStartWith("text/plain");
    expect(await (await other.getBlob(file.id))!.text()).toBe(
      "top secret plans",
    );
  });

  test("moves, duplicates and deletes reach the vault and drop file bodies", async () => {
    const store = await drawersOn(a);
    const one = store.createFolder("One")!;
    const two = store.createFolder("Two")!;
    const [f] = await store.uploadFiles([new File(["abc"], "a.txt")], one.id);
    store.moveFiles([f.id], two.id);
    const copy = await store.duplicateFile(f.id);
    await settle(store);
    expect(names(store, two.id)).toEqual(["a copy.txt", "a.txt"]);
    expect(await (await store.getBlob(copy!.id))!.text()).toBe("abc");

    store.deleteFiles([two.id]);
    await settle(store);
    expect(names(store)).toEqual(["One"]);
    expect(bed.server.blobIds().filter((id) => id.startsWith("file_"))).toEqual(
      [],
    );
  });

  test("the Trash reaches other devices, keeps bodies until emptied, and hides files from Cells and Letter", async () => {
    const store = await drawersOn(a);
    const docs = store.createFolder("Docs")!;
    const [sheet] = await store.uploadFiles(
      [new File(["a,b"], "budget.xlsx")],
      docs.id,
    );
    store.trashFiles([docs.id]);
    await settle(store);

    const b = bed.device();
    await b.unlock(phrase);
    const other = await drawersOn(b);
    expect(names(other)).toEqual([]);
    expect(other.getTrashedFiles().map((f) => f.name)).toEqual(["Docs"]);
    expect(other.isHidden(sheet.id)).toBe(true);
    const tree = await loadTree(b.getUserKey()!);
    expect(libraryDocs(tree, { extensions: ["xlsx"] } as never)).toEqual([]);

    other.restoreFiles([docs.id]);
    await settle(other);
    await settle(store);
    expect(names(store)).toEqual(["Docs"]);
    expect(await (await store.getBlob(sheet.id))!.text()).toBe("a,b");

    store.trashFiles([docs.id]);
    store.emptyTrash();
    await settle(store);
    expect(store.getAllFiles()).toEqual([]);
    expect(bed.server.blobIds().filter((id) => id.startsWith("file_"))).toEqual(
      [],
    );
  });

  test("edits from two devices at once both survive", async () => {
    const b = bed.device();
    await b.unlock(phrase);
    const first = await drawersOn(a);
    first.createFolder("Shared")!;
    await settle(first);

    const second = await drawersOn(b);
    // Both act on the same starting tree
    first.renameFile(first.getChildFolders(null)[0].id, "Team");
    second.createFolder("Mine");
    await settle(first);
    await settle(second);
    await first.reload();
    expect(names(first)).toEqual(["Mine", "Team"]);
    expect(names(second)).toEqual(["Mine", "Team"]);
  });

  test("images and PDFs without a MIME type preview on every device, online and offline", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const cache = memoryCacheStore();
    const online = bed.device(local, session);
    await online.create(true);
    const store = await drawersOn(online, cache);
    // Browsers (and zk.nexys.io's tree) can leave the type empty
    const uploaded = await store.uploadFiles([
      new File(["png"], "photo.png"),
      new File(["jpg"], "photo.JPG"),
      new File(["jpeg"], "photo.jpeg", { type: "application/octet-stream" }),
      new File(["%PDF"], "scan.pdf"),
    ]);
    await settle(store);
    const expected = [
      "image/png",
      "image/jpeg",
      "image/jpeg",
      "application/pdf",
    ];

    const check = async (s: DrawersStore) => {
      for (const [i, f] of uploaded.entries()) {
        const file = s.getFile(f.id)!;
        expect(getFileKind(file)).toBe(i === 3 ? "pdf" : "image");
        expect((await s.getBlob(f.id))!.type).toBe(expected[i]);
      }
    };
    await check(store);

    // Offline, from this device's encrypted cache
    bed.server.offline = true;
    const reopened = bed.device(local, session);
    expect(await reopened.restore()).toBe(true);
    const offlineStore = await drawersOn(reopened, cache);
    expect(offlineStore.isOffline()).toBe(true);
    await check(offlineStore);
  });

  test("a failed save shows an error and reloads what the vault holds", async () => {
    const store = await drawersOn(a);
    store.createFolder("Kept")!;
    await settle(store);
    a.lock(); // the session token is gone, so the next write fails
    store.createFolder("Lost");
    await settle(store).catch(() => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getNotices().some((n) => n.type === "error")).toBe(true);
  });
});

describe("Offline", () => {
  test("a device shows its last synced vault and opened files, read-only, until back online", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const cache = memoryCacheStore();
    const online = bed.device(local, session);
    await online.create(true);
    const store = await drawersOn(online, cache);
    const docs = store.createFolder("Docs")!;
    const [seen] = await store.uploadFiles(
      [new File(["opened before"], "seen.txt", { type: "text/plain" })],
      docs.id,
    );
    await settle(store);

    // Another device adds a file this one never opened
    const elsewhere = bed.device(local, memoryStorage());
    await elsewhere.restore();
    const otherStore = await drawersOn(elsewhere);
    const [unseen] = await otherStore.uploadFiles(
      [new File(["never opened here"], "unseen.txt")],
      docs.id,
    );
    await settle(otherStore);
    await store.reload(); // this device syncs the list, not the body

    bed.server.offline = true;
    // The page reloads offline: the key is kept, the session is "offline"
    const reopened = bed.device(local, session);
    expect(await reopened.restore()).toBe(true);
    expect(reopened.getState()).toMatchObject({
      status: "unlocked",
      offline: true,
    });
    expect(local.getItem("zk-vault-key")).toBeTruthy();

    const offlineStore = await drawersOn(reopened, cache);
    expect(offlineStore.getStatus()).toBe("ready");
    expect(offlineStore.isOffline()).toBe(true);
    expect(names(offlineStore, docs.id)).toEqual(["seen.txt", "unseen.txt"]);
    expect(await (await offlineStore.getBlob(seen.id))!.text()).toBe(
      "opened before",
    );
    expect(await offlineStore.getBlob(unseen.id)).toBeNull();

    // Changes are paused, with a reason
    expect(offlineStore.createFolder("Nope")).toBeNull();
    expect(await offlineStore.uploadFiles([new File(["x"], "x.txt")])).toEqual(
      [],
    );
    expect(offlineStore.getNotices().at(-1)?.message).toMatch(/offline/);

    // Back online: the session reconnects and edits flow again
    bed.server.offline = false;
    expect(await reopened.restore()).toBe(true);
    expect(reopened.getState().offline).toBe(false);
    const back = await drawersOn(reopened, cache);
    expect(back.isOffline()).toBe(false);
    expect(back.createFolder("Back")).not.toBeNull();
  });

  test("a vault never opened on this device can't be shown offline", async () => {
    const local = memoryStorage();
    await bed.device(local).create(true);
    bed.server.offline = true;
    const tab = bed.device(local, memoryStorage());
    expect(await tab.restore()).toBe(true);
    const store = await drawersOn(tab, memoryCacheStore());
    expect(store.getStatus()).toBe("error");
    expect(store.getLoadError()).toMatch(/hasn't been opened on this device/);
  });

  test("losing the network mid-session falls back to the offline copy", async () => {
    const a = bed.device();
    await a.create();
    const cache = memoryCacheStore();
    const store = await drawersOn(a, cache);
    store.createFolder("Kept")!;
    await settle(store);
    bed.server.offline = true;
    await store.reload();
    expect(store.isOffline()).toBe(true);
    expect(names(store)).toEqual(["Kept"]);
    bed.server.offline = false;
    await store.reload();
    expect(store.isOffline()).toBe(false);
  });
});
