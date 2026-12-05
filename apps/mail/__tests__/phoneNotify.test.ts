import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { MailStore } from "../mailStore";

// A stand-in for the Android web view: the bridge answers like
// mobile/notifications/bridge.ts does, with a "desk-app" event
const sent: Record<string, any>[] = [];
let answer: (msg: Record<string, any>) => Record<string, unknown> = () => ({});
const win = new EventTarget() as any;
win.top = win;
win.location = { href: "http://127.0.0.1:8735/mail" };
win.__DESK_ANDROID__ = true;
win.ReactNativeWebView = {
  postMessage(raw: string) {
    const msg = JSON.parse(raw);
    sent.push(msg);
    if (msg.id)
      queueMicrotask(() =>
        win.dispatchEvent(
          new CustomEvent("desk-app", {
            detail: { id: msg.id, ok: true, ...answer(msg) },
          }),
        ),
      );
  },
};
const hadWindow = "window" in globalThis;
(globalThis as any).window = win;
afterAll(() => {
  if (!hadWindow) delete (globalThis as any).window;
});

const { startPhoneMail, stopPhoneMail, followMail } =
  await import("../phoneNotify");
const { setNotificationPrefs } =
  await import("@desk/platform/appNotifications");

function fakeStore() {
  const revoked: string[] = [];
  const created: unknown[] = [];
  let listener: ((mail: any[]) => void) | null = null;
  const store = {
    mailboxSecrets: () => [
      { address: "me@nexys.io", secret: Uint8Array.from([1, 2, 3]) },
    ],
    seenTimes: () => ({ "me@nexys.io": 1_700_000_000_500 }),
    onIncoming: (l: (mail: any[]) => void) => {
      listener = l;
      return () => (listener = null);
    },
    server: {
      serverUrl: () => "https://zk.example",
      createToken: async (o: unknown) => {
        created.push(o);
        return { tokenId: "new", token: "mail.tok", expiresAt: 1_800_000_000 };
      },
      revokeToken: async (id: string) => void revoked.push(id),
    },
  };
  return {
    store: store as unknown as MailStore,
    revoked,
    created,
    incoming: (mail: any[]) => listener?.(mail),
  };
}

const status = (mail: unknown) => ({
  status: { permission: "granted", mail },
});

beforeEach(() => {
  sent.length = 0;
  answer = () => status(null);
});

describe("phone mail notifications", () => {
  test("hands the app a read-only token and the keys, and revokes the old token", async () => {
    const { store, revoked, created } = fakeStore();
    await startPhoneMail(
      store,
      { previews: true },
      {
        permission: "granted",
        mail: {
          addresses: ["me@nexys.io"],
          tokenId: "old",
          expiresAt: 0,
          previews: true,
          paused: false,
        },
      },
    );
    expect(created).toEqual([
      {
        addresses: ["me@nexys.io"],
        ttlSeconds: 90 * 24 * 3600,
        label: "Desk for Android: new-mail notifications",
      },
    ]);
    const watch = sent.find(
      (m) => m.type === "notifications:mail-watch",
    )!.watch;
    expect(watch).toMatchObject({
      v: 1,
      server: "https://zk.example",
      token: "mail.tok",
      tokenId: "new",
      mailboxes: [{ address: "me@nexys.io", secret: "AQID" }],
      seen: { "me@nexys.io": 1_700_000_000 },
    });
    expect(revoked).toEqual(["old"]);
  });

  test("without previews no key leaves the web view", async () => {
    const { store } = fakeStore();
    await startPhoneMail(store, { previews: false });
    const watch = sent.find(
      (m) => m.type === "notifications:mail-watch",
    )!.watch;
    expect(watch.mailboxes).toEqual([{ address: "me@nexys.io" }]);
  });

  test("turning off revokes the phone's token", async () => {
    const { store, revoked } = fakeStore();
    answer = (msg) =>
      msg.type === "notifications:status"
        ? status({
            tokenId: "t9",
            addresses: [],
            expiresAt: 0,
            previews: true,
            paused: false,
          })
        : status(null);
    await stopPhoneMail(store);
    expect(sent.map((m) => m.type)).toContain("notifications:mail-off");
    expect(revoked).toEqual(["t9"]);
  });

  test("mail fetched while Mail isn't on screen rings once and moves the phone's cursor", () => {
    setNotificationPrefs({ mail: true, previews: true });
    const { store, incoming } = fakeStore();
    const stop = followMail(store);
    // No document here: not on screen
    incoming([
      {
        address: "me@nexys.io",
        remoteId: "mail_1",
        at: 1,
        from: "Ada",
        subject: "Hi",
      },
    ]);
    stop();
    expect(sent[0]).toMatchObject({
      type: "notifications:show",
      channel: "mail",
      key: "mail_1",
      title: "Ada",
      body: "Hi",
    });
    expect(sent[1]).toMatchObject({
      type: "notifications:mail-seen",
      seen: { "me@nexys.io": 1_700_000_000 },
      dismiss: false,
    });
  });
});
