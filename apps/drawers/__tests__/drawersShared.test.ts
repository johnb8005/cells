import { test, expect, describe, beforeEach } from "bun:test";
import { DrawersStore, type DrawersPersistence } from "../drawersStore";
import type { DriveFile } from "../types";

// Shared with me: files other vaults shared with this one, read-only,
// with their bodies from the share.
function sharedPersistence() {
  const blobs = new Map<string, Blob>();
  let meta: DriveFile[] | null = null;
  let shared: DriveFile[] = [
    {
      id: "shared:ab12:f1",
      name: "Lease.pdf",
      type: "file",
      mimeType: "application/pdf",
      size: 4,
      parentId: null,
      createdAt: 1,
      updatedAt: 1,
      sharedBy: "Sam",
    },
  ];
  const left: string[] = [];
  const persistence: DrawersPersistence = {
    kind: "zk",
    loadMeta: () => meta,
    saveMeta: (files) => {
      meta = JSON.parse(JSON.stringify(files));
    },
    loadPrefs: () => ({}),
    savePrefs: () => {},
    putBlob: async (id, blob) => blobs.set(id, blob),
    getBlob: async (id) =>
      id.startsWith("shared:")
        ? new Blob(["%PDF"], { type: "application/pdf" })
        : (blobs.get(id) ?? null),
    deleteBlobs: async (ids) => ids.forEach((id) => blobs.delete(id)),
    loadShared: async () => shared.map((f) => ({ ...f })),
    leaveShared: async (id) => {
      left.push(id);
      shared = shared.filter((f) => f.id !== id);
    },
  };
  return { persistence, blobs, left, meta: () => meta };
}

describe("Shared with me", () => {
  let mem: ReturnType<typeof sharedPersistence>;
  let store: DrawersStore;

  beforeEach(() => {
    mem = sharedPersistence();
    store = new DrawersStore(mem.persistence);
  });

  test("lists what others shared, apart from this vault's own files", async () => {
    expect(store.hasShared()).toBe(true);
    await store.openShared();
    expect(store.isSharedView()).toBe(true);
    expect(store.getVisibleFiles().map((f) => f.name)).toEqual(["Lease.pdf"]);
    expect(store.getFile("shared:ab12:f1")?.sharedBy).toBe("Sam");
    // Own files aren't in the list, and leaving shows them again
    store.setCurrentFolder(null);
    expect(store.isSharedView()).toBe(false);
    expect(store.getVisibleFiles().map((f) => f.name)).not.toContain(
      "Lease.pdf",
    );
  });

  test("selection works on shared files", async () => {
    await store.openShared();
    store.selectAll();
    expect(store.getSelectedItems().map((f) => f.id)).toEqual([
      "shared:ab12:f1",
    ]);
  });

  test("a copy can be kept in My Drawers", async () => {
    await store.openShared();
    const copy = await store.saveSharedCopy("shared:ab12:f1");
    expect(copy?.name).toBe("Lease.pdf");
    expect(copy?.parentId).toBeNull();
    expect(copy?.sharedBy).toBeUndefined();
    expect(mem.meta()?.some((f) => f.name === "Lease.pdf")).toBe(true);
    expect(await (await store.getBlob(copy!.id))!.text()).toBe("%PDF");
  });

  test("removing one takes it off the list", async () => {
    await store.openShared();
    await store.leaveShared("shared:ab12:f1");
    expect(mem.left).toEqual(["shared:ab12:f1"]);
    expect(store.getVisibleFiles()).toEqual([]);
  });

  test("this browser's storage has no Shared with me", () => {
    const local = new DrawersStore({
      ...mem.persistence,
      loadShared: undefined,
    });
    expect(local.hasShared()).toBe(false);
  });
});
