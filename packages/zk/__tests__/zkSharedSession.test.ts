// One vault session for every Desk page on the origin: other tabs, installed
// app windows and desktop windows unlock and lock together.
import { test, expect, describe, beforeEach } from "bun:test";
import type { ZkSession } from "../zkSession";
import {
  memoryStorage,
  sessionChannels,
  zkTestbed,
} from "../../../test/zkTestbed";
import { fakeAuthenticator } from "../../../test/fakeAuthenticator";

const bed = zkTestbed();
let channels: ReturnType<typeof sessionChannels>;
/** This browser profile's localStorage, shared by its pages. */
let local: Storage;

beforeEach(() => {
  bed.reset();
  channels = sessionChannels();
  local = memoryStorage();
});

/** A new Desk page (tab or window): its own sessionStorage, the profile's localStorage. */
function page(webauthn?: Parameters<typeof bed.device>[2]): ZkSession {
  return bed.device(local, memoryStorage(), webauthn, channels.end());
}

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("Shared vault session", () => {
  test("unlocking in one app unlocks the pages already open", async () => {
    const letter = page();
    const cells = page();
    const calendar = page();
    await letter.create(false);
    const vaultId = letter.getState().vaultId;

    await until(() => cells.getState().status === "unlocked");
    await until(() => calendar.getState().status === "unlocked");
    expect(cells.getState().vaultId).toBe(vaultId);
    expect(calendar.getState().vaultId).toBe(vaultId);
    expect(cells.getVault()).toBeTruthy();
    // Not remembered: nothing outlives the open pages
    expect(local.getItem("zk-vault-key")).toBeNull();
  });

  test("a page opened later asks an open one, without the phrase", async () => {
    const letter = page();
    const phrase = await letter.create(false);
    expect(phrase).toBeTruthy();

    const mail = page();
    expect(mail.hasStoredKey()).toBe(false);
    expect(await mail.restore()).toBe(true);
    expect(mail.getState().vaultId).toBe(letter.getState().vaultId);
  });

  test("a page opened later unlocks by itself, even if its app doesn't ask", async () => {
    const letter = page();
    await letter.create(false);
    const contacts = page();
    await until(() => contacts.getState().status === "unlocked");
    expect(contacts.getState().vaultId).toBe(letter.getState().vaultId);
  });

  test("with no other page open it stays locked", async () => {
    await page().create(false);
    // Letter's tab is closed: nobody is left on the channel to answer
    channels = sessionChannels();
    const cells = page();
    expect(await cells.restore()).toBe(false);
    expect(cells.getState().status).toBe("locked");
  });

  test("locking in one app locks every page and forgets the key", async () => {
    const letter = page();
    const cells = page();
    await letter.create(true);
    await until(() => cells.getState().status === "unlocked");
    expect(cells.getState().remembered).toBe(true);

    cells.lock();
    await until(() => letter.getState().status === "locked");
    expect(letter.getVault()).toBeNull();
    expect(letter.hasStoredKey()).toBe(false);
    expect(local.getItem("zk-vault-key")).toBeNull();
    // A page opened afterwards stays locked too
    expect(await page().restore()).toBe(false);
  });

  test("a passkey sign-in in one app unlocks the others", async () => {
    const authenticator = fakeAuthenticator();
    const first = page(authenticator);
    await first.createWithPasskey();
    first.lock();
    await new Promise((r) => setTimeout(r, 20));

    const notes = page(authenticator);
    const drawers = page(authenticator);
    expect(await notes.unlockWithPasskey()).toBe(false);
    await until(() => drawers.getState().status === "unlocked");
    expect(drawers.getState().vaultId).toBe(notes.getState().vaultId);
  });

  test("switching vaults in one app switches the others", async () => {
    const other = bed.device();
    const otherPhrase = await other.create();

    const letter = page();
    const cells = page();
    await letter.create(false);
    await until(() => cells.getState().status === "unlocked");

    await letter.unlock(otherPhrase);
    await until(() => cells.getState().vaultId === other.getState().vaultId);
    expect(cells.getState().status).toBe("unlocked");
  });

  test("pages on another ZK Store server are left alone", async () => {
    const letter = page();
    const elsewhere = bed.device(
      local,
      memoryStorage(),
      undefined,
      channels.end(),
    );
    // Same profile, but this page was pointed at a self-hosted server
    (elsewhere as unknown as { state: { server: string } }).state.server =
      "https://zk.example.org";
    await letter.create(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(elsewhere.getState().status).toBe("locked");
  });
});
