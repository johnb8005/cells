import { test, expect, describe, beforeAll, beforeEach } from "bun:test";
import { ZkSession } from "../zk/zkSession";
import { applyDiff, diffSnapshots, treeToEntries } from "../zk/zkTree";
import { DrawersStore, type DrawersPersistence } from "../drawers/drawersStore";
import { zkPersistence } from "../drawers/drawersZk";
import { memoryCacheStore, type ZkCacheStore } from "../zk/zkCache";
import { fakeZkServer, type FakeZkServer } from "./helpers/fakeZkServer";
import { fakeAuthenticator } from "./helpers/fakeAuthenticator";
import type { WebAuthnApi } from "../zk/zkPasskey";
import type { Tree } from "@nexys/zk-store";

const wasm = await Bun.file(
  "node_modules/@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm",
).arrayBuffer();

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
    clear: () => items.clear(),
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size;
    },
  };
}

let server: FakeZkServer;

/** A browser profile: its own storage, talking to the shared fake server. */
function device(
  local = memoryStorage(),
  session = memoryStorage(),
  webauthn?: WebAuthnApi,
) {
  return new ZkSession({
    wasm: () => wasm,
    fetch: server.fetch,
    local,
    session,
    webauthn,
  });
}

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

function contains(haystack: Uint8Array, needle: string): boolean {
  const n = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= haystack.length - n.length; i++) {
    for (let j = 0; j < n.length; j++)
      if (haystack[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}

beforeEach(() => {
  server = fakeZkServer();
});

describe("ZkSession", () => {
  test("a new vault opens again from its recovery phrase on another device", async () => {
    const a = device();
    const phrase = await a.create();
    expect(phrase.split(/[\s-]+/)).toHaveLength(12);
    expect(a.getState().status).toBe("unlocked");

    const b = device();
    await b.unlock(phrase);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
  });

  test("the key stays in the tab unless remembered, and lock forgets it", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const a = device(local, session);
    await a.create(false);
    expect(session.getItem("zk-vault-key")).toBeTruthy();
    expect(local.getItem("zk-vault-key")).toBeNull();

    // Reloading the tab restores the vault without the phrase
    const reloaded = device(local, session);
    expect(await reloaded.restore()).toBe(true);
    expect(reloaded.getState().vaultId).toBe(a.getState().vaultId);

    reloaded.lock();
    expect(session.getItem("zk-vault-key")).toBeNull();
    expect(await device(local, session).restore()).toBe(false);
  });

  test("parallel restores open one session that keeps working", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    await device(local, session).create();
    const tab = device(local, session);
    const results = await Promise.all([tab.restore(), tab.restore()]);
    expect(results).toEqual([true, true]);
    const store = await drawersOn(tab);
    expect(store.getStatus()).toBe("ready");
  });

  test("remember keeps the key across browser restarts", async () => {
    const local = memoryStorage();
    const a = device(local);
    await a.create(true);
    const restarted = device(local, memoryStorage());
    expect(await restarted.restore()).toBe(true);
    expect(restarted.getState().remembered).toBe(true);
  });

  test("wrong phrases give a readable error and stay locked", async () => {
    const a = device();
    await expect(a.unlock("not a phrase")).rejects.toThrow(
      /valid recovery phrase/,
    );
    expect(a.getState()).toMatchObject({ status: "locked" });
    expect(a.getState().error).toMatch(/valid recovery phrase/);

    // A well-formed phrase nobody registered
    const other = device();
    const phrase = await other.create();
    const lonely = fakeZkServer();
    const c = new ZkSession({
      wasm: () => wasm,
      fetch: lonely.fetch,
      local: memoryStorage(),
      session: memoryStorage(),
    });
    await expect(c.unlock(phrase)).rejects.toThrow(/No vault/);
  });
});

describe("Drawers on a ZK vault", () => {
  let phrase: string;
  let a: ZkSession;

  beforeEach(async () => {
    a = device();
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
    for (const bytes of server.allBytes()) {
      expect(contains(bytes, "top secret")).toBe(false);
      expect(contains(bytes, "plan.txt")).toBe(false);
      expect(contains(bytes, "Docs")).toBe(false);
    }

    const b = device();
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
    expect(server.blobIds().filter((id) => id.startsWith("file_"))).toEqual([]);
  });

  test("edits from two devices at once both survive", async () => {
    const b = device();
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
    const online = device(local, session);
    await online.create(true);
    const store = await drawersOn(online, cache);
    const docs = store.createFolder("Docs")!;
    const [seen] = await store.uploadFiles(
      [new File(["opened before"], "seen.txt", { type: "text/plain" })],
      docs.id,
    );
    await settle(store);

    // Another device adds a file this one never opened
    const elsewhere = device(local, memoryStorage());
    await elsewhere.restore();
    const otherStore = await drawersOn(elsewhere);
    const [unseen] = await otherStore.uploadFiles(
      [new File(["never opened here"], "unseen.txt")],
      docs.id,
    );
    await settle(otherStore);
    await store.reload(); // this device syncs the list, not the body

    server.offline = true;
    // The page reloads offline: the key is kept, the session is "offline"
    const reopened = device(local, session);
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
    server.offline = false;
    expect(await reopened.restore()).toBe(true);
    expect(reopened.getState().offline).toBe(false);
    const back = await drawersOn(reopened, cache);
    expect(back.isOffline()).toBe(false);
    expect(back.createFolder("Back")).not.toBeNull();
  });

  test("a vault never opened on this device can't be shown offline", async () => {
    const local = memoryStorage();
    await device(local).create(true);
    server.offline = true;
    const tab = device(local, memoryStorage());
    expect(await tab.restore()).toBe(true);
    const store = await drawersOn(tab, memoryCacheStore());
    expect(store.getStatus()).toBe("error");
    expect(store.getLoadError()).toMatch(/hasn't been opened on this device/);
  });

  test("losing the network mid-session falls back to the offline copy", async () => {
    const a = device();
    await a.create();
    const cache = memoryCacheStore();
    const store = await drawersOn(a, cache);
    store.createFolder("Kept")!;
    await settle(store);
    server.offline = true;
    await store.reload();
    expect(store.isOffline()).toBe(true);
    expect(names(store)).toEqual(["Kept"]);
    server.offline = false;
    await store.reload();
    expect(store.isOffline()).toBe(false);
  });
});

describe("Passkeys", () => {
  test("sign up with a passkey, then sign in with it alone", async () => {
    const authenticator = fakeAuthenticator();
    const a = device(memoryStorage(), memoryStorage(), authenticator);
    const { recoveryPhrase, passkeyUnlocks } = await a.createWithPasskey();
    expect(recoveryPhrase.split(/[\s-]+/)).toHaveLength(12);
    expect(passkeyUnlocks).toBe(true);
    expect(a.getState().status).toBe("unlocked");
    const vaultId = a.getState().vaultId;

    // The server holds only a wrapped key for the passkey, bound to the vault
    const [cred] = [...server.credentials.values()];
    expect(cred.wrapped).toBeTruthy();
    expect(cred.vault).toBe(vaultId);

    // Later, a fresh tab on the same device: one touch, no phrase
    const b = device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(false);
    expect(b.getState()).toMatchObject({ status: "unlocked", vaultId });
    // And the recovery phrase still works on other devices
    const c = device();
    await c.unlock(recoveryPhrase);
    expect(c.getState().vaultId).toBe(vaultId);
  });

  test("a passkey without PRF asks for the phrase once, then the vault opens", async () => {
    const authenticator = fakeAuthenticator(false);
    const a = device(memoryStorage(), memoryStorage(), authenticator);
    const { recoveryPhrase, passkeyUnlocks } = await a.createWithPasskey();
    expect(passkeyUnlocks).toBe(false);

    const b = device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(true);
    expect(b.needsPhraseForPasskey()).toBe(true);
    expect(b.getState().status).toBe("locked");
    await b.unlock(recoveryPhrase);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
    expect(b.needsPhraseForPasskey()).toBe(false);
  });

  test("adding a passkey to a phrase vault lets it unlock by itself", async () => {
    const authenticator = fakeAuthenticator();
    const a = device(memoryStorage(), memoryStorage(), authenticator);
    await a.create();
    expect(await a.addPasskey()).toBe(true);
    expect(a.getState().status).toBe("unlocked");

    const b = device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(false);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
  });

  test("a cancelled passkey prompt gives a readable error and stays locked", async () => {
    const empty = fakeAuthenticator();
    const a = device(memoryStorage(), memoryStorage(), empty);
    await expect(a.unlockWithPasskey()).rejects.toThrow(/cancelled/);
    expect(a.getState().status).toBe("locked");
  });
});

describe("zkTree", () => {
  test("files left in a folder deleted elsewhere move to the top level", () => {
    const tree: Tree = {
      files: {
        f1: {
          name: "a.txt",
          size: 1,
          uploaded: 1,
          wrappedFileKey: "k",
          folder: "gone",
        },
      },
      folders: { gone: { name: "Gone", parent: null, created: 1 } },
    };
    const before = treeToEntries(tree);
    const after = before.filter((e) => e.id !== "gone");
    applyDiff(tree, diffSnapshots(before, after), new Map());
    expect(tree.folders).toEqual({});
    expect(tree.files.f1.folder).toBeUndefined();
  });

  test("new files without a stored body are not written to the tree", () => {
    const tree: Tree = { files: {} };
    applyDiff(
      tree,
      {
        upserts: [
          {
            id: "x",
            name: "x",
            type: "file",
            parentId: null,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
        removed: [],
      },
      new Map(),
    );
    expect(tree.files).toEqual({});
  });
});
