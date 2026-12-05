import { describe, expect, test } from "bun:test";
import { seal, newMailboxKey, toBase64 } from "../../apps/mail/seal";
import { fromBase64, openSealed } from "../notifications/sealed";
import { decodeWords, mailNote, senderName } from "../notifications/headers";
import {
  checkMail,
  isMailWatch,
  markSeen,
  type MailWatch,
} from "../notifications/mailCheck";

const enc = new TextEncoder();

describe("openSealed", () => {
  test("opens what Mail's WebCrypto seal makes", async () => {
    const { secret, publicKey } = await newMailboxKey();
    const box = await seal(publicKey, enc.encode("hello from the server"));
    expect(new TextDecoder().decode(openSealed(secret, box))).toBe(
      "hello from the server",
    );
  });

  test("refuses a tampered box and the wrong key", async () => {
    const { secret, publicKey } = await newMailboxKey();
    const other = await newMailboxKey();
    const box = await seal(publicKey, enc.encode("x"));
    const bad = box.slice();
    bad[bad.length - 1]! ^= 1;
    expect(() => openSealed(secret, bad)).toThrow();
    expect(() => openSealed(other.secret, box)).toThrow();
  });

  test("base64 both ways", () => {
    const bytes = Uint8Array.from({ length: 50 }, (_, i) => i * 5);
    expect([...fromBase64(toBase64(bytes))]).toEqual([...bytes]);
    expect([...fromBase64("-_8")]).toEqual([0xfb, 0xff]);
  });
});

describe("headers", () => {
  test("decodes encoded words", () => {
    expect(decodeWords("=?UTF-8?B?w4lsw6lvbm9yZQ==?=")).toBe("Éléonore");
    expect(decodeWords("=?utf-8?q?Caf=C3=A9_au_lait?=")).toBe("Café au lait");
    expect(
      decodeWords("=?ISO-8859-1?Q?Andr=E9?= =?ISO-8859-1?Q?_Pirard?="),
    ).toBe("André Pirard");
    expect(decodeWords("Plain subject")).toBe("Plain subject");
  });

  test("sender names", () => {
    expect(senderName('"Ada Lovelace" <ada@example.com>')).toBe("Ada Lovelace");
    expect(senderName("Bob <bob@example.com>")).toBe("Bob");
    expect(senderName("<carol@example.com>")).toBe("carol@example.com");
    expect(senderName("dan@example.com")).toBe("dan@example.com");
  });

  test("a note without previews says only where it went", () => {
    expect(mailNote(null, "me@nexys.io")).toEqual({
      title: "New email",
      body: "To me@nexys.io",
    });
    expect(
      mailNote({ from: "Ada <a@x.io>", subject: "" }, "me@nexys.io"),
    ).toEqual({
      title: "Ada",
      body: "(no subject)",
    });
  });
});

async function entry(
  publicKey: Uint8Array,
  id: string,
  at: number,
  from: string,
  subject: string,
) {
  const meta = await seal(
    publicKey,
    enc.encode(JSON.stringify({ from, subject })),
  );
  return { id, folder: "inbox", at, size: 100, meta: toBase64(meta) };
}

function server(lists: Record<string, unknown[] | number>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    calls.push(input);
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer tok",
    );
    const address = decodeURIComponent(new URL(input).pathname.split("/")[2]!);
    const since = Number(new URL(input).searchParams.get("since") ?? -1);
    const list = lists[address];
    if (typeof list === "number") return new Response("{}", { status: list });
    const messages = (list ?? []).filter(
      (e) => (e as { at: number }).at > since,
    );
    return Response.json({ messages });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function watch(over: Partial<MailWatch> = {}): MailWatch {
  return {
    v: 1,
    server: "https://zk.example",
    token: "tok",
    tokenId: "t1",
    expiresAt: 2_000_000_000,
    mailboxes: [],
    seen: {},
    notified: [],
    ...over,
  };
}

describe("checkMail", () => {
  test("notifies what's new, decrypted on the phone, and remembers it", async () => {
    const { secret, publicKey } = await newMailboxKey();
    const old = await entry(publicKey, "mail_old", 900, "Old <o@x.io>", "Old");
    const fresh = await entry(
      publicKey,
      "mail_new",
      1100,
      "Ada <a@x.io>",
      "=?UTF-8?Q?Caf=C3=A9?=",
    );
    const { fetchImpl, calls } = server({ "me@nexys.io": [fresh, old] });
    const w = watch({
      mailboxes: [{ address: "me@nexys.io", secret: toBase64(secret) }],
      seen: { "me@nexys.io": 1000 },
    });
    const first = await checkMail(w, fetchImpl);
    expect(first.status).toBe("ok");
    expect(first.mail).toEqual([
      {
        id: "mail_new",
        address: "me@nexys.io",
        at: 1100,
        title: "Ada",
        body: "Café",
      },
    ]);
    expect(calls[0]).toBe(
      "https://zk.example/mail/me%40nexys.io/messages?folder=inbox&since=999",
    );
    expect(first.watch.seen["me@nexys.io"]).toBe(1100);
    // Nothing twice
    expect((await checkMail(first.watch, fetchImpl)).mail).toEqual([]);
  });

  test("without the key it still says that mail came", async () => {
    const { publicKey } = await newMailboxKey();
    const e = await entry(publicKey, "mail_1", 1100, "Ada <a@x.io>", "Secret");
    const { fetchImpl } = server({ "me@nexys.io": [e] });
    const r = await checkMail(
      watch({
        mailboxes: [{ address: "me@nexys.io" }],
        seen: { "me@nexys.io": 1000 },
      }),
      fetchImpl,
    );
    expect(r.mail[0]).toMatchObject({
      title: "New email",
      body: "To me@nexys.io",
    });
  });

  test("a new address starts quietly from its newest message", async () => {
    const { publicKey } = await newMailboxKey();
    const e = await entry(publicKey, "mail_1", 1100, "A <a@x.io>", "S");
    const { fetchImpl } = server({ "new@nexys.io": [e] });
    const r = await checkMail(
      watch({ mailboxes: [{ address: "new@nexys.io" }] }),
      fetchImpl,
    );
    expect(r.mail).toEqual([]);
    expect(r.watch.seen["new@nexys.io"]).toBe(1100);
  });

  test("a refused token pauses the watch", async () => {
    const { fetchImpl, calls } = server({ "me@nexys.io": 401 });
    const r = await checkMail(
      watch({
        mailboxes: [{ address: "me@nexys.io" }],
        seen: { "me@nexys.io": 1 },
      }),
      fetchImpl,
    );
    expect(r.status).toBe("unauthorized");
    expect(r.watch.paused).toBe(true);
    expect((await checkMail(r.watch, fetchImpl)).mail).toEqual([]);
    expect(calls.length).toBe(1);
  });

  test("a network failure keeps the cursor", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    const w = watch({
      mailboxes: [{ address: "me@nexys.io" }],
      seen: { "me@nexys.io": 5 },
    });
    const r = await checkMail(w, fetchImpl);
    expect(r.status).toBe("error");
    expect(r.watch.seen["me@nexys.io"]).toBe(5);
  });

  test("markSeen only moves forward, for watched addresses", () => {
    const w = watch({
      mailboxes: [{ address: "me@nexys.io" }],
      seen: { "me@nexys.io": 50 },
    });
    expect(markSeen(w, "me@nexys.io", 40).seen["me@nexys.io"]).toBe(50);
    expect(markSeen(w, "me@nexys.io", 60).seen["me@nexys.io"]).toBe(60);
    expect(markSeen(w, "other@nexys.io", 60)).toBe(w);
  });

  test("isMailWatch", () => {
    expect(isMailWatch(watch())).toBe(true);
    expect(isMailWatch({ ...watch(), server: "http://evil.example" })).toBe(
      false,
    );
    expect(isMailWatch({ ...watch(), mailboxes: [{ address: 1 }] })).toBe(
      false,
    );
    expect(isMailWatch(null)).toBe(false);
  });
});
