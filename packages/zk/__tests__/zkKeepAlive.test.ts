import { test, expect, describe, beforeEach } from "bun:test";
import { getBlob } from "@nexys/zk-store";
import { RENEW_AFTER, ZkSession, isKeyRejected } from "../zkSession";
import {
  memoryStorage,
  zkTestbed,
  zkWasm as wasm,
} from "../../../test/zkTestbed";

const bed = zkTestbed();
beforeEach(() => bed.reset());

/**
 * A device whose calls to /vault/session can be made to fail, with a clock
 * the test moves.
 */
function device(local = memoryStorage(), session = memoryStorage()) {
  const ctl = {
    clock: 1_000_000,
    sessionStatus: 200 as number,
    sessionBody: {} as Record<string, string>,
    opened: 0,
  };
  const z = new ZkSession({
    wasm: () => wasm,
    local,
    session,
    channel: null,
    now: () => ctl.clock,
    fetch: async (req) => {
      if (new URL(req.url).pathname === "/vault/session") {
        ctl.opened++;
        if (ctl.sessionStatus !== 200)
          return Response.json(ctl.sessionBody, { status: ctl.sessionStatus });
      }
      return bed.server.fetch(req);
    },
  });
  return { z, ctl };
}

describe("staying signed in", () => {
  test("the server session is renewed with the key before its token runs out", async () => {
    const { z, ctl } = device();
    await z.create(true);
    expect(ctl.opened).toBe(1);

    // Soon after: nothing to do
    ctl.clock += RENEW_AFTER / 2;
    await z.keepAlive();
    expect(ctl.opened).toBe(1);

    // Hours later (e.g. the phone wakes the app): a fresh session
    ctl.clock += RENEW_AFTER;
    await z.keepAlive();
    expect(ctl.opened).toBe(2);
    expect(z.getState().status).toBe("unlocked");
    // and the vault still works on it
    expect(await getBlob("nothing-here")).toBeNull();
  });

  test("a failed renewal keeps the vault and tries again later", async () => {
    const { z, ctl } = device();
    await z.create(true);
    ctl.clock += RENEW_AFTER + 1;
    ctl.sessionStatus = 502;
    await z.keepAlive();
    expect(z.getState().status).toBe("unlocked");
    ctl.sessionStatus = 200;
    await z.keepAlive();
    expect(ctl.opened).toBe(3);
  });

  test("a key rotated elsewhere locks on renewal", async () => {
    const { z, ctl } = device();
    await z.create(true);
    ctl.clock += RENEW_AFTER + 1;
    ctl.sessionStatus = 410;
    ctl.sessionBody = { error: "This key was replaced by a key rotation" };
    await z.keepAlive();
    expect(z.getState().status).toBe("locked");
    expect(z.hasStoredKey()).toBe(false);
  });

  test("a server error while reopening keeps the kept key", async () => {
    const local = memoryStorage();
    const first = device(local);
    await first.z.create(true);

    // The app restarts while the server is redeploying
    const { z, ctl } = device(local);
    ctl.sessionStatus = 502;
    expect(await z.restore()).toBe(true);
    expect(z.getState()).toMatchObject({ status: "unlocked", offline: true });
    expect(z.hasStoredKey()).toBe(true);

    // The next check reconnects
    ctl.sessionStatus = 200;
    await z.keepAlive();
    expect(z.getState()).toMatchObject({ status: "unlocked", offline: false });
    expect(z.getVault()).not.toBeNull();
  });

  test("a rotated key is still forgotten when reopening", async () => {
    const local = memoryStorage();
    await device(local).z.create(true);
    const { z, ctl } = device(local);
    ctl.sessionStatus = 410;
    expect(await z.restore()).toBe(false);
    expect(z.getState().status).toBe("locked");
    expect(z.hasStoredKey()).toBe(false);
  });

  test("only a turned-away key counts as rejected", () => {
    expect(
      isKeyRejected(new Error("This key was replaced by a key rotation.")),
    ).toBe(true);
    expect(
      isKeyRejected(
        new Error("Failed to open vault: New vaults are closed on this server"),
      ),
    ).toBe(true);
    expect(isKeyRejected(new Error("Failed to open vault: 502"))).toBe(false);
    expect(isKeyRejected(new TypeError("Failed to fetch"))).toBe(false);
  });
});
