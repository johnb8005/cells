import { beforeEach, describe, expect, test } from "bun:test";
import { ZkLibrary } from "@desk/zk/zkLibrary";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import {
  READER_LIBRARY,
  drawersVaultId,
  hashOf,
  linkKey,
  newDocId,
  readLinks,
  readVaultPdf,
  saveToVault,
  setLibraryForTests,
  syncAction,
  vaultDoc,
  vaultPdfs,
  writeLink,
  type VaultLink,
} from "../readerVault";

const link = (over: Partial<VaultLink> = {}): VaultLink => ({
  docId: "pdf_1",
  hash: "aaa",
  vaultUpdatedAt: 100,
  syncedAt: 100,
  ...over,
});

describe("what a linked PDF needs", () => {
  test("nothing when neither side changed", () => {
    expect(syncAction(link(), "aaa", { updatedAt: 100 })).toBe("none");
  });
  test("a change here goes up", () => {
    expect(syncAction(link(), "bbb", { updatedAt: 100 })).toBe("push");
  });
  test("a newer vault copy comes down", () => {
    expect(syncAction(link(), "aaa", { updatedAt: 200 })).toBe("pull");
  });
  test("both changed: the reader picks", () => {
    expect(syncAction(link(), "bbb", { updatedAt: 200 })).toBe("conflict");
  });
  test("a deleted vault copy", () => {
    expect(syncAction(link(), "aaa", null)).toBe("missing");
  });
});

describe("links", () => {
  test("only sources Reader can open again are linked", () => {
    expect(linkKey({ kind: "file", path: "/home/ann/a.pdf" })).toBe(
      "file:/home/ann/a.pdf",
    );
    expect(linkKey({ kind: "drawers", id: "f1" })).toBe("drawers:f1");
    expect(linkKey({ kind: "vault", id: "v" })).toBeNull();
    expect(linkKey({ kind: "app", id: "x", name: "a.pdf" })).toBeNull();
    expect(linkKey(null)).toBeNull();
  });

  test("are kept per source, and dropped", () => {
    const storage = memoryStorage();
    writeLink("file:/a.pdf", link(), storage);
    writeLink("drawers:f1", link({ docId: "pdf_2" }), storage);
    expect(readLinks(storage)["file:/a.pdf"]?.docId).toBe("pdf_1");
    writeLink("file:/a.pdf", null, storage);
    expect(Object.keys(readLinks(storage))).toEqual(["drawers:f1"]);
  });

  test("knows the files Drawers already syncs", () => {
    const storage = memoryStorage();
    storage.setItem(
      "drawers-vault-links",
      JSON.stringify({ f1: { vaultId: "v9", hash: "x" } }),
    );
    expect(drawersVaultId("f1", storage)).toBe("v9");
    expect(drawersVaultId("f2", storage)).toBeNull();
  });
});

const bed = zkTestbed();
beforeEach(() => bed.reset());

const pdf = (text: string, name = "Lease.pdf") =>
  new File([`%PDF-1.4\n${text}`], name, { type: "application/pdf" });

describe("the vault", () => {
  test("a PDF saved from here is listed, read back, and updated in place", async () => {
    const phone = bed.device();
    await phone.create();
    const cacheStore = memoryCacheStore();
    setLibraryForTests(
      () =>
        new ZkLibrary(phone.getUserKey()!, READER_LIBRARY, {
          cacheStore,
          storage: memoryStorage(),
        }),
    );

    const docId = newDocId();
    const first = pdf("one");
    const saved = await saveToVault(docId, first);
    expect((await vaultPdfs())!.map((d) => d.name)).toEqual(["Lease.pdf"]);
    const back = await readVaultPdf(saved.id);
    expect(await back!.text()).toBe("%PDF-1.4\none");

    const l: VaultLink = {
      docId,
      hash: await hashOf(first),
      vaultUpdatedAt: saved.updatedAt,
      syncedAt: 0,
    };
    expect(syncAction(l, await hashOf(first), await vaultDoc(docId))).toBe(
      "none",
    );

    // Changed on this device: it goes up over the same document
    const edited = pdf("two");
    expect(syncAction(l, await hashOf(edited), await vaultDoc(docId))).toBe(
      "push",
    );
    await new Promise((r) => setTimeout(r, 5));
    const again = await saveToVault(docId, edited);
    const docs = (await vaultPdfs())!;
    expect(docs).toHaveLength(1);
    expect(await (await readVaultPdf(again.id))!.text()).toBe("%PDF-1.4\ntwo");

    // Seen from the first link, the vault copy is newer now
    expect(syncAction(l, await hashOf(first), await vaultDoc(docId))).toBe(
      "pull",
    );
  });
});
