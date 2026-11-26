import { test, expect, describe, beforeEach } from "bun:test";
import { DrawersStore, type DrawersPersistence } from "../drawersStore";
import {
  parseCsv,
  sortFiles,
  uniqueName,
  getFileKind,
  resolveMimeType,
  validateName,
} from "../drawersUtils";
import type { DriveFile } from "../types";

function memoryPersistence(initial: DriveFile[] | null = null) {
  const blobs = new Map<string, Blob>();
  let meta = initial;
  const persistence: DrawersPersistence = {
    loadMeta: () => meta,
    saveMeta: (files) => {
      meta = JSON.parse(JSON.stringify(files));
    },
    loadPrefs: () => ({}),
    savePrefs: () => {},
    putBlob: async (id, blob) => blobs.set(id, blob),
    getBlob: async (id) => blobs.get(id) ?? null,
    deleteBlobs: async (ids) => ids.forEach((id) => blobs.delete(id)),
  };
  return { persistence, blobs, meta: () => meta };
}

const file = (name: string, content = "x", type = "text/plain") =>
  new File([content], name, { type });

describe("DrawersStore", () => {
  let mem: ReturnType<typeof memoryPersistence>;
  let store: DrawersStore;

  beforeEach(() => {
    mem = memoryPersistence();
    store = new DrawersStore(mem.persistence);
  });

  test("starts with default folders and persists them", () => {
    expect(store.getVisibleFiles().map((f) => f.name)).toEqual([
      "Documents",
      "Images",
      "Spreadsheets",
    ]);
    expect(mem.meta()).toHaveLength(3);
  });

  test("uploads keep the original bytes and avoid name clashes", async () => {
    await store.uploadFiles([file("notes.txt", "one")]);
    await store.uploadFiles([file("notes.txt", "two")]);
    const names = store
      .getVisibleFiles()
      .filter((f) => f.type === "file")
      .map((f) => f.name);
    expect(names).toEqual(["notes (1).txt", "notes.txt"]);
    const copy = store
      .getVisibleFiles()
      .find((f) => f.name === "notes (1).txt")!;
    expect(await (await store.getBlob(copy.id))!.text()).toBe("two");
  });

  test("new folders get a unique name and enter rename mode", () => {
    const a = store.createFolder()!;
    const b = store.createFolder()!;
    expect(a.name).toBe("Untitled folder");
    expect(b.name).toBe("Untitled folder (1)");
    expect(store.getRenamingId()).toBe(b.id);
  });

  test("rename rejects empty names and duplicates", () => {
    const docs = store.getFile("folder_documents")!;
    expect(store.renameFile(docs.id, "   ")).toBe("Name can't be empty");
    expect(store.renameFile(docs.id, "images")).toContain("already exists");
    expect(store.renameFile(docs.id, "Papers")).toBeNull();
    expect(store.getFile(docs.id)!.name).toBe("Papers");
  });

  test("a folder can't be moved into itself or its subfolders", () => {
    const docs = "folder_documents";
    store.setCurrentFolder(docs);
    const inner = store.createFolder("Inner")!;
    expect(store.canMoveInto([docs], inner.id)).toBe(false);
    expect(store.moveFiles([docs], inner.id)).toBe(0);
    expect(store.moveFiles([inner.id], "folder_images")).toBe(1);
    expect(store.getFile(inner.id)!.parentId).toBe("folder_images");
  });

  test("deleting a folder removes its contents and their blobs", async () => {
    store.setCurrentFolder("folder_documents");
    const sub = store.createFolder("Sub")!;
    store.setCurrentFolder(sub.id);
    const [uploaded] = await store.uploadFiles([file("a.txt")]);
    expect(mem.blobs.has(uploaded.id)).toBe(true);
    store.setCurrentFolder(null);
    store.deleteFiles(["folder_documents"]);
    await Promise.resolve();
    expect(store.getFile(sub.id)).toBeUndefined();
    expect(store.getFile(uploaded.id)).toBeUndefined();
    expect(mem.blobs.has(uploaded.id)).toBe(false);
  });

  test("deleting puts items in the Trash, and Undo brings them back", async () => {
    const sub = store.createFolder("Sub", "folder_documents")!;
    const [inner] = await store.uploadFiles([file("a.txt")], sub.id);
    store.select("folder_documents");
    expect(store.trashFiles(["folder_documents"])).toBe(1);
    // Gone from every listing, contents included, but nothing deleted yet
    expect(store.getVisibleFiles().map((f) => f.name)).toEqual([
      "Images",
      "Spreadsheets",
    ]);
    expect(store.getSelectedFiles().size).toBe(0);
    expect(store.isHidden(inner.id)).toBe(true);
    store.setSearchQuery("a.txt");
    expect(store.getVisibleFiles()).toEqual([]);
    store.setSearchQuery("");
    expect(mem.blobs.has(inner.id)).toBe(true);
    expect(
      mem.meta()!.find((f) => f.id === "folder_documents")!.trashedAt,
    ).toBeNumber();

    store.openTrash();
    expect(store.getVisibleFiles().map((f) => f.name)).toEqual(["Documents"]);

    const notice = store.getNotices().at(-1)!;
    expect(notice.action?.label).toBe("Undo");
    notice.action!.run();
    expect(store.getTrashedFiles()).toEqual([]);
    expect(store.getFile(inner.id)!.parentId).toBe(sub.id);
    expect(store.isHidden(inner.id)).toBe(false);
  });

  test("restoring goes to My Drawers when the old folder is gone, and frees the name", () => {
    const a = store.createFolder("A", "folder_images")!;
    store.trashFiles([a.id]);
    store.createFolder("A", "folder_images");
    store.trashFiles(["folder_images"]);
    store.deleteFiles(["folder_images"]);
    store.restoreFiles([a.id]);
    expect(store.getFile(a.id)!.parentId).toBeNull();
    expect(store.getFile(a.id)!.name).toBe("A");
    const again = store.createFolder("A", null)!;
    store.trashFiles([again.id]);
    store.restoreFiles([again.id]);
    expect(store.getFile(again.id)!.name).toBe("A (1)");
  });

  test("emptying the Trash deletes for good, and old items go by themselves", async () => {
    const [old] = await store.uploadFiles([file("old.txt")]);
    const [recent] = await store.uploadFiles([file("recent.txt")]);
    store.trashFiles([old.id, recent.id]);
    store.getFile(old.id)!.trashedAt = Date.now() - 31 * 24 * 3600 * 1000;
    const saved = mem.meta()!;
    saved.find((f) => f.id === old.id)!.trashedAt =
      Date.now() - 31 * 24 * 3600 * 1000;
    const reopened = new DrawersStore(memoryPersistence(saved).persistence);
    expect(reopened.getTrashedFiles().map((f) => f.name)).toEqual([
      "recent.txt",
    ]);

    store.emptyTrash();
    await Promise.resolve();
    expect(store.getTrashedFiles()).toEqual([]);
    expect(mem.blobs.size).toBe(0);
  });

  test("uploading a folder recreates its folders", async () => {
    const created = await store.uploadFiles([
      { file: file("a.txt"), path: "Trip/a.txt" },
      { file: file("b.png"), path: "Trip/Photos/b.png" },
      { file: file("c.png"), path: "Trip/Photos/c.png" },
      file("loose.txt"),
    ]);
    expect(created).toHaveLength(6);
    const trip = store.getVisibleFiles().find((f) => f.name === "Trip")!;
    expect(
      store
        .getChildren(trip.id)
        .map((f) => f.name)
        .sort(),
    ).toEqual(["Photos", "a.txt"]);
    const photos = store.getChildren(trip.id).find((f) => f.type === "folder")!;
    expect(store.getChildren(photos.id)).toHaveLength(2);
    // The same folder again gets its own name rather than merging
    await store.uploadFiles([{ file: file("a.txt"), path: "Trip/a.txt" }]);
    expect(
      store
        .getVisibleFiles()
        .filter((f) => f.name.startsWith("Trip"))
        .map((f) => f.name),
    ).toEqual(["Trip", "Trip (1)"]);
    expect(store.getNotices().at(-1)!.message).toBe(
      'Uploaded "Trip (1)" (1 file)',
    );
  });

  test("duplicating a folder copies the whole tree", async () => {
    store.setCurrentFolder("folder_documents");
    await store.uploadFiles([file("a.txt", "hello")]);
    store.setCurrentFolder(null);
    const copy = (await store.duplicateFile("folder_documents"))!;
    expect(copy.name).toBe("Documents copy");
    const children = store.getChildren(copy.id);
    expect(children.map((f) => f.name)).toEqual(["a.txt"]);
    expect(await (await store.getBlob(children[0].id))!.text()).toBe("hello");
  });

  test("search looks across all folders", async () => {
    store.setCurrentFolder("folder_images");
    await store.uploadFiles([file("holiday.png", "x", "image/png")]);
    store.setCurrentFolder(null);
    store.setSearchQuery("holi");
    expect(store.getVisibleFiles().map((f) => f.name)).toEqual(["holiday.png"]);
    expect(store.getLocation(store.getVisibleFiles()[0])).toBe(
      "My Drawers / Images",
    );
  });

  test("shift-select selects the range in visible order", () => {
    const ids = store.getVisibleFiles().map((f) => f.id);
    store.select(ids[0]);
    store.select(ids[2], "range");
    expect(store.getSelectedFiles().size).toBe(3);
    store.select(ids[1], "toggle");
    expect(store.getSelectedFiles().has(ids[1])).toBe(false);
  });

  test("migrates legacy inline content to blob storage", async () => {
    const legacy: DriveFile[] = [
      {
        id: "old",
        name: "old.txt",
        type: "file",
        mimeType: "text/plain",
        parentId: null,
        createdAt: 1,
        updatedAt: 1,
        content: "legacy body",
      },
    ];
    const m = memoryPersistence(legacy);
    const s = new DrawersStore(m.persistence);
    await new Promise((r) => setTimeout(r, 0));
    expect(await (await s.getBlob("old"))!.text()).toBe("legacy body");
    expect(m.meta()![0].content).toBeUndefined();
  });
});

describe("drawers utils", () => {
  test("uniqueName numbers before the extension", () => {
    expect(uniqueName("a.txt", ["a.txt", "A (1).txt"])).toBe("a (2).txt");
    expect(uniqueName("v1.2", ["v1.2"], true)).toBe("v1.2 (1)");
  });

  test("sortFiles keeps folders first and sorts names naturally", () => {
    const mk = (name: string, type: "file" | "folder" = "file"): DriveFile => ({
      id: name,
      name,
      type,
      parentId: null,
      createdAt: 0,
      updatedAt: 0,
    });
    const sorted = sortFiles(
      [mk("file10"), mk("file2"), mk("Zeta", "folder")],
      "name",
      "asc",
    );
    expect(sorted.map((f) => f.name)).toEqual(["Zeta", "file2", "file10"]);
  });

  test("getFileKind", () => {
    const k = (name: string, mimeType?: string) =>
      getFileKind({ type: "file", name, mimeType });
    expect(k("a.xlsx")).toBe("spreadsheet");
    expect(k("a.csv", "text/csv")).toBe("spreadsheet");
    expect(k("a.md")).toBe("text");
    expect(k("a.pdf")).toBe("pdf");
    expect(k("a.bin", "image/png")).toBe("image");
    // Vault files from zk.nexys.io carry no MIME type: go by the extension
    expect(k("photo.png")).toBe("image");
    expect(k("photo.JPG")).toBe("image");
    expect(k("photo.jpeg", "application/octet-stream")).toBe("image");
    expect(k("scan.pdf", "")).toBe("pdf");
  });

  test("resolveMimeType falls back to the extension", () => {
    expect(resolveMimeType({ name: "a.png" })).toBe("image/png");
    expect(resolveMimeType({ name: "a.jpg", mimeType: "" })).toBe("image/jpeg");
    expect(
      resolveMimeType({ name: "a.pdf", mimeType: "application/octet-stream" }),
    ).toBe("application/pdf");
    expect(resolveMimeType({ name: "a.png", mimeType: "image/webp" })).toBe(
      "image/webp",
    );
    expect(resolveMimeType({ name: "a.unknown" })).toBe("");
  });

  test("validateName", () => {
    expect(validateName("ok")).toBeNull();
    expect(validateName("a/b")).not.toBeNull();
  });

  test("parseCsv handles quotes and CRLF", () => {
    expect(parseCsv('a,"b,c"\r\n1,"say ""hi"""\n')).toEqual([
      ["a", "b,c"],
      ["1", 'say "hi"'],
    ]);
  });
});
