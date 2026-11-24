import { test, expect, beforeEach } from "bun:test";
import { ZkLibrary, type LibraryOptions } from "../zkLibrary";
import { memoryCacheStore } from "../zkCache";
import {
  CONFLICT_MESSAGE,
  changeLink,
  docShare,
  joinLink,
  previewShareLink,
  setMemberRole,
  shareDoc,
} from "../zkShares";
import type { ZkSession } from "../zkSession";
import { memoryStorage, zkTestbed } from "../../../test/zkTestbed";

const bed = zkTestbed();
beforeEach(() => bed.reset());

const CELLS: LibraryOptions = {
  folderName: "Cells",
  extensions: [".xlsx", ".csv"],
};
const APP = "https://desk.example/cells";
// The SDK builds share links from the current page
(globalThis as { location?: unknown }).location ??= new URL(APP);

// Each person has their own browser: storage for versions and a cache
function person() {
  const session = bed.device();
  const storage = memoryStorage();
  const cacheStore = memoryCacheStore();
  return {
    session,
    lib: () =>
      new ZkLibrary(session.getUserKey()!, CELLS, { storage, cacheStore }),
  };
}

const xlsx = (text: string) => new Blob([text]);
const read = async (lib: ZkLibrary, id: string) =>
  new TextDecoder().decode((await lib.open(id))!.data);
const hashOf = (url: string) => url.slice(url.indexOf("#"));

async function join(who: ZkSession, url: string, name: string) {
  const preview = (await previewShareLink(hashOf(url)))!;
  return { preview, id: (await joinLink(who.getUserKey()!, preview, name))! };
}

test("an editor and the owner take turns saving a shared document, and a stale save is refused", async () => {
  const owner = person();
  const ownerPhrase = await owner.session.create();
  const doc = await owner.lib().save({
    docId: "wb1",
    name: "Budget.xlsx",
    data: xlsx("v1"),
  });
  const share = await shareDoc(
    owner.session.getUserKey()!,
    doc.id,
    "editor",
    APP,
  );
  expect(share.url!.startsWith(`${APP}#share:`)).toBe(true);
  await owner.lib().noteVersion(doc.id);

  const ana = person();
  const anaPhrase = await ana.session.create();
  const { preview, id } = await join(ana.session, share.url!, "Ana");
  expect(preview.role).toBe("editor");
  expect(preview.manifest.name).toBe("Budget.xlsx");
  const listed = (await ana.lib().list()).find((d) => d.id === id)!;
  expect(listed).toMatchObject({ name: "Budget.xlsx", readOnly: false });
  const opened = (await ana.lib().open(id))!;
  expect(new TextDecoder().decode(opened.data)).toBe("v1");
  await ana.lib().save({
    docId: opened.doc.docId,
    name: "Budget.xlsx",
    data: xlsx("v2 by Ana"),
  });

  // The owner sees Ana's version, though this browser kept v1
  await owner.session.unlock(ownerPhrase);
  expect(await read(owner.lib(), doc.id)).toBe("v2 by Ana");
  const own = (await owner.lib().list()).find((d) => d.docId === "wb1")!;
  expect(own.shared).toBe(true);
  // A shared document keeps its file id, so the share keeps pointing at it
  const again = await owner.lib().save({
    docId: "wb1",
    name: "Budget.xlsx",
    data: xlsx("v3 by owner"),
  });
  expect(again.id).toBe(doc.id);

  // Ana saving on top of v2 would lose the owner's v3: refused
  await ana.session.unlock(anaPhrase);
  await expect(
    ana.lib().save({
      docId: opened.doc.docId,
      name: "Budget.xlsx",
      data: xlsx("stale"),
    }),
  ).rejects.toThrow(CONFLICT_MESSAGE);
  expect(await read(ana.lib(), id)).toBe("v3 by owner");

  // Made a viewer, Ana still reads it but can't save
  await owner.session.unlock(ownerPhrase);
  const details = (await docShare(owner.session.getUserKey()!, doc.id, APP))!;
  expect(details.info.members.map((m) => [m.name, m.role])).toEqual([
    ["Ana", "editor"],
  ]);
  await setMemberRole(
    details.shareId,
    details.info.members[0]!.memberId,
    "viewer",
  );
  await ana.session.unlock(anaPhrase);
  const viewOnly = (await ana.lib().open(id))!;
  expect(viewOnly.doc.readOnly).toBe(true);
  await expect(
    ana.lib().save({
      docId: viewOnly.doc.docId,
      name: "Budget.xlsx",
      data: xlsx("nope"),
    }),
  ).rejects.toThrow("You can only view this document");
});

test("a view-only link lists the document as read-only, and leaving removes it", async () => {
  const owner = person();
  await owner.session.create();
  const doc = await owner.lib().save({
    docId: "wb1",
    name: "Plan.xlsx",
    data: xlsx("plan"),
  });
  const share = await shareDoc(
    owner.session.getUserKey()!,
    doc.id,
    "viewer",
    APP,
  );
  // A new link, still view-only; the old one stops working
  const url = await changeLink(
    owner.session.getUserKey()!,
    share.shareId,
    "viewer",
    APP,
  );
  await expect(previewShareLink(hashOf(share.url!))).rejects.toThrow();

  const bo = person();
  await bo.session.create();
  const { id } = await join(bo.session, url, "Bo");
  const listed = (await bo.lib().list()).find((d) => d.id === id)!;
  expect(listed).toMatchObject({ name: "Plan.xlsx", readOnly: true });
  expect(await read(bo.lib(), id)).toBe("plan");
  await bo.lib().remove(id);
  expect((await bo.lib().list()).some((d) => d.id === id)).toBe(false);
});
