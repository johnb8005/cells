import { test, expect, describe, beforeEach } from "bun:test";
import { DrawersStore, type DrawersPersistence } from "../drawersStore";
import { zkPersistence } from "../drawersZk";
import { DrawersSync, type LocalSide } from "../drawersSync";
import type { ZkSession } from "@desk/zk/zkSession";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import type { DriveFile } from "../types";

const bed = zkTestbed();
beforeEach(() => bed.reset());

/** Files kept in "this browser", in memory. */
function memoryPersistence(): DrawersPersistence {
  const blobs = new Map<string, Blob>();
  let meta: DriveFile[] | null = [];
  return {
    kind: "local",
    loadMeta: () => meta,
    saveMeta: (files) => {
      meta = JSON.parse(JSON.stringify(files));
    },
    loadPrefs: () => ({}),
    savePrefs: () => {},
    putBlob: async (id, blob) => void blobs.set(id, blob),
    getBlob: async (id) => blobs.get(id) ?? null,
    deleteBlobs: async (ids) => ids.forEach((id) => blobs.delete(id)),
  };
}

const prefs = memoryPersistence();

/** Drawers on the vault, as the vault view (or another device) sees it. */
async function vaultView(session: ZkSession) {
  const store = new DrawersStore(null);
  await store.setPersistence(
    zkPersistence(session.getUserKey()!, prefs, {
      cacheStore: memoryCacheStore(),
    }),
  );
  return store;
}

function localSide(store: DrawersStore): LocalSide {
  return {
    available: () => store.isReady(),
    getAllFiles: () => store.getAllFiles(),
    getFile: (id) => store.getFile(id),
    getBlob: (id) => store.getBlob(id),
    replaceContent: (id, blob, changes) =>
      store.replaceContent(id, blob, changes),
  };
}

const text = async (store: DrawersStore, id: string) =>
  (await store.getBlob(id))!.text();

/** The vault's file by path ("Docs/a.txt"), freshly read. */
async function vaultFile(session: ZkSession, path: string) {
  const view = await vaultView(session);
  const parts = path.split("/");
  let parent: string | null = null;
  for (const name of parts.slice(0, -1)) {
    const folder: DriveFile | undefined = view
      .getChildFolders(parent)
      .find((f) => f.name === name);
    if (!folder) return null;
    parent = folder.id;
  }
  const file = view
    .getChildren(parent)
    .find((f) => f.name === parts.at(-1) && f.type === "file");
  return file ? { view, file, text: await text(view, file.id) } : null;
}

describe("syncing files kept in this browser to the vault", () => {
  let a: ZkSession;
  let local: DrawersStore;
  let sync: DrawersSync;
  let locked: boolean;

  beforeEach(async () => {
    a = bed.device();
    await a.create();
    local = new DrawersStore(memoryPersistence());
    locked = false;
    sync = new DrawersSync({
      local: localSide(local),
      vaultKey: () => (locked ? null : a.getUserKey()),
      storage: memoryStorage(),
      cacheStore: memoryCacheStore(),
    });
  });

  /** A file here at this path, folders made where missing. */
  async function localFile(path: string, body: string) {
    const parts = path.split("/");
    let parent: string | null = null;
    for (const name of parts.slice(0, -1)) {
      parent = (
        local.getChildFolders(parent).find((f) => f.name === name) ??
        local.createFolder(name, parent)!
      ).id;
    }
    const [file] = await local.uploadFiles(
      [new File([body], parts.at(-1)!)],
      parent,
    );
    return file;
  }

  test("uploads into the same folder path and marks the file synced", async () => {
    const plan = await localFile("Work/Q1/plan.txt", "draft one");
    expect(sync.getState(plan.id)).toBeNull();

    expect(await sync.syncFiles([plan.id])).toBe(1);
    expect(sync.getState(plan.id)).toBe("synced");
    const copy = await vaultFile(a, "Work/Q1/plan.txt");
    expect(copy?.text).toBe("draft one");

    // A second file in the same folder reuses the vault's folders
    const notes = await localFile("Work/Q1/notes.txt", "hello");
    await sync.syncFiles([notes.id]);
    const view = await vaultView(a);
    expect(view.getChildFolders(null).map((f) => f.name)).toEqual(["Work"]);
  });

  test("syncing a folder syncs every file inside", async () => {
    await localFile("Trip/day1.txt", "1");
    await localFile("Trip/day2.txt", "2");
    const trip = local.getChildFolders(null)[0];
    expect(await sync.syncFiles([trip.id])).toBe(2);
    expect((await vaultFile(a, "Trip/day2.txt"))?.text).toBe("2");
  });

  test("a rename here is pushed up and keeps the vault file", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    const before = sync.getLink(plan.id)!.vaultId;

    local.renameFile(plan.id, "final plan.txt");
    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("synced");
    expect(sync.getLink(plan.id)!.vaultId).toBe(before);
    expect((await vaultFile(a, "final plan.txt"))?.text).toBe("v1");
    expect(await vaultFile(a, "plan.txt")).toBeNull();
  });

  test("a rename in the same millisecond as the upload still goes up", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    local.renameFile(plan.id, "quick.txt");
    // Fast machines: the rename's timestamp can equal the last synced one
    local.getFile(plan.id)!.updatedAt = sync.getLink(plan.id)!.localUpdatedAt;
    await sync.syncNow();
    expect(await vaultFile(a, "quick.txt")).not.toBeNull();
  });

  test("new content here goes up under a new vault id and the old body is dropped", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    const before = sync.getLink(plan.id)!.vaultId;

    await local.replaceContent(plan.id, new Blob(["version two"]), {});
    await sync.syncNow();
    const after = sync.getLink(plan.id)!.vaultId;
    expect(after).not.toBe(before);
    expect((await vaultFile(a, "plan.txt"))?.text).toBe("version two");
    expect(bed.server.blobIds().some((id) => id.endsWith(before))).toBe(false);
  });

  test("a newer vault copy comes down, name included", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);

    // Edited elsewhere (the vault view, another device, the web app)
    const { view, file } = (await vaultFile(a, "plan.txt"))!;
    await view.replaceContent(file.id, new Blob(["edited in the vault"]), {
      name: "plan v2.txt",
    });
    await view.reload();

    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("synced");
    expect(await text(local, plan.id)).toBe("edited in the vault");
    expect(local.getFile(plan.id)!.name).toBe("plan v2.txt");

    // And nothing more to do after that
    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("synced");
    expect(await text(local, plan.id)).toBe("edited in the vault");
  });

  test("an edit in the vault in the same millisecond as the sync comes down", async () => {
    // A fast machine: the upload and the edit share a modified time
    const realNow = Date.now;
    const fixed = realNow();
    Date.now = () => fixed;
    try {
      const plan = await localFile("plan.txt", "v1");
      await sync.syncFiles([plan.id]);
      const { view, file } = (await vaultFile(a, "plan.txt"))!;
      await view.replaceContent(file.id, new Blob(["edited in the vault"]), {
        name: "plan v2.txt",
      });
      await view.reload();
      await sync.syncNow();
      expect(await text(local, plan.id)).toBe("edited in the vault");
      expect(local.getFile(plan.id)!.name).toBe("plan v2.txt");
    } finally {
      Date.now = realNow;
    }
  });

  test("changes on both sides are a conflict until one copy is kept", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    const { view, file } = (await vaultFile(a, "plan.txt"))!;
    await view.replaceContent(file.id, new Blob(["theirs"]), {});
    await view.reload();
    await local.replaceContent(plan.id, new Blob(["mine"]), {});

    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("conflict");
    // Nothing was overwritten
    expect(await text(local, plan.id)).toBe("mine");
    expect((await vaultFile(a, "plan.txt"))?.text).toBe("theirs");

    await sync.keep(plan.id, "local");
    expect(sync.getState(plan.id)).toBe("synced");
    expect((await vaultFile(a, "plan.txt"))?.text).toBe("mine");
  });

  test("keeping the vault copy brings it down", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    const { view, file } = (await vaultFile(a, "plan.txt"))!;
    await view.replaceContent(file.id, new Blob(["theirs"]), {});
    await view.reload();
    await local.replaceContent(plan.id, new Blob(["mine"]), {});
    await sync.syncNow();

    await sync.keep(plan.id, "vault");
    expect(sync.getState(plan.id)).toBe("synced");
    expect(await text(local, plan.id)).toBe("theirs");
  });

  test("a vault copy moved to the Trash shows as missing; syncing again re-uploads", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    const { view, file } = (await vaultFile(a, "plan.txt"))!;
    view.trashFiles([file.id]);
    await view.reload();

    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("missing");
    await sync.syncFiles([plan.id]);
    expect(sync.getState(plan.id)).toBe("synced");
    expect((await vaultFile(a, "plan.txt"))?.text).toBe("v1");
  });

  test("the same file already in the vault is linked, not uploaded twice", async () => {
    const plan = await localFile("Docs/plan.txt", "same body");
    await sync.syncFiles([plan.id]);
    const vaultId = sync.getLink(plan.id)!.vaultId;

    // Another browser with its own copy of the file
    const other = new DrawersStore(memoryPersistence());
    await other.uploadFiles(
      [{ file: new File(["same body"], "plan.txt"), path: "Docs/plan.txt" }],
      null,
    );
    const theirs = other.getAllFiles().find((f) => f.type === "file")!;
    const otherSync = new DrawersSync({
      local: localSide(other),
      vaultKey: () => a.getUserKey(),
      storage: memoryStorage(),
      cacheStore: memoryCacheStore(),
    });
    await otherSync.syncFiles([theirs.id]);
    expect(otherSync.getLink(theirs.id)!.vaultId).toBe(vaultId);
    const view = await vaultView(a);
    const docs = view.getChildFolders(null)[0];
    expect(view.getChildren(docs.id).map((f) => f.name)).toEqual(["plan.txt"]);
  });

  test("waits while the vault is locked, then catches up", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    locked = true;
    local.renameFile(plan.id, "renamed.txt");
    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("paused");
    await expect(sync.syncFiles([plan.id])).rejects.toThrow(
      /Connect your vault/,
    );

    locked = false;
    await sync.syncNow();
    expect(sync.getState(plan.id)).toBe("synced");
    expect(await vaultFile(a, "renamed.txt")).not.toBeNull();
  });

  test("stop syncing leaves both copies", async () => {
    const plan = await localFile("plan.txt", "v1");
    await sync.syncFiles([plan.id]);
    sync.unlink([plan.id]);
    expect(sync.getState(plan.id)).toBeNull();
    expect((await vaultFile(a, "plan.txt"))?.text).toBe("v1");
    expect(await text(local, plan.id)).toBe("v1");
  });
});
