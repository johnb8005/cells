import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { applyDiff, diffSnapshots, treeToEntries } from "../zkTree";
import { ZkSession } from "../zkSession";
import {
  memoryStorage,
  zkTestbed,
  zkWasm as wasm,
} from "../../../test/zkTestbed";
import { fakeZkServer } from "../../../test/fakeZkServer";
import { fakeAuthenticator } from "../../../test/fakeAuthenticator";
import { connectAnswerUrl, parseConnectHash, type Tree } from "@nexys/zk-store";

const bed = zkTestbed();
beforeEach(() => bed.reset());

describe("ZkSession", () => {
  test("a new vault opens again from its recovery phrase on another device", async () => {
    const a = bed.device();
    const phrase = await a.create();
    expect(phrase.split(/[\s-]+/)).toHaveLength(12);
    expect(a.getState().status).toBe("unlocked");

    const b = bed.device();
    await b.unlock(phrase);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
  });

  test("the key stays in the tab unless remembered, and lock forgets it", async () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const a = bed.device(local, session);
    await a.create(false);
    expect(session.getItem("zk-vault-key")).toBeTruthy();
    expect(local.getItem("zk-vault-key")).toBeNull();

    // Reloading the tab restores the vault without the phrase
    const reloaded = bed.device(local, session);
    expect(await reloaded.restore()).toBe(true);
    expect(reloaded.getState().vaultId).toBe(a.getState().vaultId);

    reloaded.lock();
    expect(session.getItem("zk-vault-key")).toBeNull();
    expect(await bed.device(local, session).restore()).toBe(false);
  });

  test("remember keeps the key across browser restarts", async () => {
    const local = memoryStorage();
    const a = bed.device(local);
    await a.create(true);
    const restarted = bed.device(local, memoryStorage());
    expect(await restarted.restore()).toBe(true);
    expect(restarted.getState().remembered).toBe(true);
  });

  test("wrong phrases give a readable error and stay locked", async () => {
    const a = bed.device();
    await expect(a.unlock("not a phrase")).rejects.toThrow(
      /valid recovery phrase/,
    );
    expect(a.getState()).toMatchObject({ status: "locked" });
    expect(a.getState().error).toMatch(/valid recovery phrase/);

    // A well-formed phrase nobody registered
    const other = bed.device();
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

describe("Sign in with ZK Store", () => {
  // The page's URL and tab storage, which the SDK's redirect sign-in uses
  let page: { origin: string; pathname: string; search: string; hash: string };
  let wentTo: string | null;
  const g = globalThis as Record<string, unknown>;
  const saved = {
    location: g.location,
    history: g.history,
    sessionStorage: g.sessionStorage,
  };

  beforeEach(() => {
    wentTo = null;
    page = {
      origin: "https://desk.example",
      pathname: "/desk/drawers",
      search: "",
      hash: "",
    };
    g.location = Object.assign(page, {
      assign: (url: string) => void (wentTo = url),
    });
    g.history = { replaceState: () => void (page.hash = "") };
    g.sessionStorage = memoryStorage();
  });
  afterEach(() => Object.assign(globalThis, saved));

  /** Go to ZK Store from a new device and come back with ZK Store's answer. */
  async function roundTrip(
    answer: { userKeyRaw: Uint8Array } | { error: string },
  ) {
    const local = memoryStorage();
    const session = memoryStorage();
    await bed.device(local, session).signInWithZkStore(true);
    expect(wentTo).toStartWith("https://zk.nexys.io/#connect:");
    const request = parseConnectHash(new URL(wentTo!).hash)!;
    expect(request.origin).toBe("https://desk.example");
    expect(request.returnTo).toBe("https://desk.example/desk/drawers");
    expect(request.appName).toBe("Desk");
    const sent = JSON.parse(
      Buffer.from(new URL(wentTo!).hash.slice(9), "base64url").toString(),
    );
    expect(sent.device).toBe(true);
    // ZK Store's web app answers; the page loads again with it
    page.hash = new URL(await connectAnswerUrl(request, answer)).hash;
    return { back: bed.device(local, session), local, session };
  }

  test("brings back the account's vault, without its phrase or a new passkey", async () => {
    const a = bed.device();
    await a.create();
    const userKeyRaw = a.getVault()!.exportKey();

    const { back, local } = await roundTrip({ userKeyRaw });
    expect(back.hasSignInAnswer()).toBe(true);
    expect(await back.restore()).toBe(true);
    expect(back.getState().vaultId).toBe(a.getState().vaultId);
    expect(back.getState().remembered).toBe(true);
    expect(local.getItem("zk-vault-key")).toBeTruthy();
    // The key left the URL
    expect(page.hash).toBe("");
    expect(back.hasSignInAnswer()).toBe(false);
  });

  test("a declined sign-in stays locked and says why", async () => {
    const { back } = await roundTrip({ error: "Access was declined." });
    expect(await back.restore()).toBe(false);
    expect(back.getState().status).toBe("locked");
    expect(back.getState().error).toContain("declined");
  });

  test("an answer meant for another tab is refused", async () => {
    const a = bed.device();
    await a.create();
    const { back, session } = await roundTrip({
      userKeyRaw: a.getVault()!.exportKey(),
    });
    session.clear();
    expect(await back.restore()).toBe(false);
    expect(back.getState().error).toBeTruthy();
  });
});

describe("Passkeys", () => {
  test("sign up with a passkey, then sign in with it alone", async () => {
    const authenticator = fakeAuthenticator();
    const a = bed.device(memoryStorage(), memoryStorage(), authenticator);
    const { recoveryPhrase, passkeyUnlocks } = await a.createWithPasskey();
    expect(recoveryPhrase.split(/[\s-]+/)).toHaveLength(12);
    expect(passkeyUnlocks).toBe(true);
    expect(a.getState().status).toBe("unlocked");
    const vaultId = a.getState().vaultId;

    // The server holds only a wrapped key for the passkey, bound to the vault
    const [cred] = [...bed.server.credentials.values()];
    expect(cred.wrapped).toBeTruthy();
    expect(cred.vault).toBe(vaultId);

    // Later, a fresh tab on the same device: one touch, no phrase
    const b = bed.device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(false);
    expect(b.getState()).toMatchObject({ status: "unlocked", vaultId });
    // And the recovery phrase still works on other devices
    const c = bed.device();
    await c.unlock(recoveryPhrase);
    expect(c.getState().vaultId).toBe(vaultId);
  });

  test("a passkey without PRF asks for the phrase once, then the vault opens", async () => {
    const authenticator = fakeAuthenticator(false);
    const a = bed.device(memoryStorage(), memoryStorage(), authenticator);
    const { recoveryPhrase, passkeyUnlocks } = await a.createWithPasskey();
    expect(passkeyUnlocks).toBe(false);

    const b = bed.device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(true);
    expect(b.needsPhraseForPasskey()).toBe(true);
    expect(b.getState().status).toBe("locked");
    await b.unlock(recoveryPhrase);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
    expect(b.needsPhraseForPasskey()).toBe(false);
  });

  test("adding a passkey to a phrase vault lets it unlock by itself", async () => {
    const authenticator = fakeAuthenticator();
    const a = bed.device(memoryStorage(), memoryStorage(), authenticator);
    await a.create();
    expect(await a.addPasskey()).toBe(true);
    expect(a.getState().status).toBe("unlocked");

    const b = bed.device(memoryStorage(), memoryStorage(), authenticator);
    expect(await b.unlockWithPasskey()).toBe(false);
    expect(b.getState().vaultId).toBe(a.getState().vaultId);
  });

  test("a cancelled passkey prompt gives a readable error and stays locked", async () => {
    const empty = fakeAuthenticator();
    const a = bed.device(memoryStorage(), memoryStorage(), empty);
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
