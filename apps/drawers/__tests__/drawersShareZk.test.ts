import { test, expect, beforeEach } from "bun:test";
import { DrawersStore, type DrawersPersistence } from "../drawersStore";
import { zkPersistence } from "../drawersZk";
import type { ZkSession } from "@desk/zk/zkSession";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { joinLink, previewShareLink, shareDoc } from "@desk/zk/zkShares";
import { zkTestbed } from "../../../test/zkTestbed";

const bed = zkTestbed();
beforeEach(() => bed.reset());

const APP = "https://desk.example/drawers";
(globalThis as { location?: unknown }).location ??= new URL(APP);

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

async function drawersOn(session: ZkSession) {
  const store = new DrawersStore(null);
  await store.setPersistence(
    zkPersistence(session.getUserKey()!, prefs, {
      cacheStore: memoryCacheStore(),
    }),
  );
  return store;
}

test("a file shared from Drawers opens in the other person's Shared with me", async () => {
  // The owner uploads a file to their vault and shares it by link
  const owner = bed.device();
  await owner.create();
  const mine = await drawersOn(owner);
  const [lease] = await mine.uploadFiles([
    new File(["the lease"], "Lease.txt", { type: "text/plain" }),
  ]);
  await mine.reload();
  const share = await shareDoc(
    owner.getUserKey()!,
    lease!.id,
    "viewer",
    APP,
    "Sam",
  );
  expect(share.url!.startsWith(`${APP}#share:`)).toBe(true);

  // Someone else opens the link, makes a vault and joins
  const ana = bed.device();
  await ana.create();
  const hash = share.url!.slice(share.url!.indexOf("#"));
  const preview = (await previewShareLink(hash))!;
  expect(preview.manifest).toMatchObject({
    name: "Lease.txt",
    ownerName: "Sam",
  });
  const id = (await joinLink(ana.getUserKey()!, preview, "Ana"))!;

  const theirs = await drawersOn(ana);
  expect(theirs.hasShared()).toBe(true);
  await theirs.openShared();
  const listed = theirs.getFile(id)!;
  expect(listed).toMatchObject({ name: "Lease.txt", sharedBy: "Sam" });
  expect(theirs.getVisibleFiles().map((f) => f.id)).toEqual([id]);
  expect(await (await theirs.getBlob(id))!.text()).toBe("the lease");

  // A copy of their own, then off the list
  const copy = await theirs.saveSharedCopy(id);
  expect(copy?.name).toBe("Lease.txt");
  await theirs.reload();
  expect(await (await theirs.getBlob(copy!.id))!.text()).toBe("the lease");
  await theirs.leaveShared(id);
  expect(theirs.getVisibleFiles()).toEqual([]);
});
