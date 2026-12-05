import { beforeEach, describe, expect, test } from "bun:test";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { ZkLibrary, type LibraryOptions } from "@desk/zk/zkLibrary";
import type { ZkSession } from "@desk/zk/zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import { listMessages } from "../mailbox";
import { MailServer, type SendRequest } from "../mailServer";
import { MailStore, type MailKeys } from "../mailStore";
import { buildEml } from "../mime";
import type { ContactKey } from "@desk/people/contact";
import type { NewPerson } from "@desk/people/directory";
import {
  deskContactKey,
  newIdentityKeys,
  publicKeyValue,
} from "@desk/people/identity";
import type { DeskKeyPair } from "../pgp";
import { fromBase64, seal } from "../seal";
import { PLAIN, REPLY } from "./fixtures";

const bed = zkTestbed();
beforeEach(() => bed.reset());

type Stored = {
  id: string;
  folder: "inbox" | "sent";
  at: number;
  size: number;
  sealed: Uint8Array;
};

/**
 * ZK Store's mail endpoints over HTTP, in memory, as zk-store's
 * routes/mail.rs answers them: what Desk's MailServer really calls.
 */
class FakeZkMail {
  enabled = true;
  domains = ["desk.test"];
  mailboxes = new Map<
    string,
    {
      publicKey: string;
      wrappedSecret: string;
      createdAt: number;
      messages: Stored[];
    }
  >();
  sent: SendRequest[] = [];
  calls: string[] = [];
  private seq = 0;
  readonly client = new MailServer({
    baseUrl: () => "https://zk.test",
    auth: () => ({ Authorization: "Bearer vault" }),
    fetch: (url, init) => this.handle(url, init ?? {}),
  });

  /** Mail arriving from outside: sealed to the address's key and kept. */
  async deliver(address: string, eml: string) {
    const box = this.mailboxes.get(address);
    if (!box) throw new Error(`no mailbox ${address}`);
    const sealed = await seal(
      fromBase64(box.publicKey),
      new TextEncoder().encode(eml),
    );
    box.messages.push({
      id: `mail_${String(++this.seq).padStart(4, "0")}`,
      folder: "inbox",
      at: 1_790_000_000 + this.seq,
      size: sealed.byteLength,
      sealed,
    });
  }

  private async handle(url: string, init: RequestInit): Promise<Response> {
    const method = init.method ?? "GET";
    const u = new URL(url);
    this.calls.push(`${method} ${u.pathname}${u.search}`);
    const json = (body: unknown, status = 200) =>
      Response.json(body, { status });
    const error = (status: number, message: string) =>
      json({ error: message }, status);
    if (!this.enabled) return error(404, "Not found");
    const path = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const body = init.body ? JSON.parse(init.body as string) : null;

    if (method === "GET" && u.pathname === "/mail/mailboxes")
      return json({
        domains: this.domains,
        mailboxes: [...this.mailboxes].map(([address, m]) => ({
          address,
          publicKey: m.publicKey,
          wrappedSecret: m.wrappedSecret,
          createdAt: m.createdAt,
        })),
      });
    if (method === "POST" && u.pathname === "/vault/mailbox") {
      const domain = body.address.split("@")[1];
      if (!this.domains.includes(domain))
        return error(400, "Not one of this server's mail domains");
      if (this.mailboxes.has(body.address))
        return error(409, "That address is taken");
      this.mailboxes.set(body.address, {
        publicKey: body.publicKey,
        wrappedSecret: body.wrappedSecret,
        createdAt: 1_790_000_000,
        messages: [],
      });
      return json({
        address: body.address,
        publicKey: body.publicKey,
        createdAt: 1_790_000_000,
      });
    }
    if (method === "DELETE" && path[0] === "vault" && path[1] === "mailbox") {
      this.mailboxes.delete(path[2]!);
      return new Response(null, { status: 204 });
    }
    if (method === "POST" && u.pathname === "/mail/send") {
      if (!this.mailboxes.has(body.from)) return error(404, "No such mailbox");
      this.sent.push(body);
      const id = `mail_${String(++this.seq).padStart(4, "0")}`;
      this.mailboxes.get(body.from)!.messages.push({
        id,
        folder: "sent",
        at: 1_790_000_000 + this.seq,
        size: 1,
        sealed: new Uint8Array(),
      });
      return json({ id, messageId: `<sent-${this.seq}@provider.test>` });
    }
    if (path[0] === "mail" && path[2] === "messages") {
      const box = this.mailboxes.get(path[1]!);
      if (!box) return error(404, "No such mailbox");
      if (method === "GET" && path.length === 3) {
        const folder = u.searchParams.get("folder");
        const since = u.searchParams.get("since");
        return json({
          messages: [...box.messages]
            .reverse()
            .filter((m) => !folder || m.folder === folder)
            .filter((m) => !since || m.at > Number(since))
            .map(({ id, folder, at, size }) => ({
              id,
              folder,
              at,
              size,
              meta: "",
            })),
        });
      }
      const found = box.messages.find((m) => m.id === path[3]);
      if (!found) return error(404, "No such message");
      if (method === "GET")
        return new Response(found.sealed as Uint8Array<ArrayBuffer>);
      if (method === "DELETE") {
        box.messages = box.messages.filter((m) => m !== found);
        return new Response(null, { status: 204 });
      }
    }
    return error(404, "Not found");
  }
}

/** A Desk key and an address book, in memory. */
function keyring(identity: DeskKeyPair | null) {
  const book = new Map<string, ContactKey[]>();
  const saved: NewPerson[] = [];
  const keys: MailKeys = {
    identity: async () => identity,
    keysFor: (a) => book.get(a.toLowerCase()) ?? [],
    isContact: (a) => book.has(a.toLowerCase()),
    save: (p) => {
      saved.push(p);
      const list = book.get(p.email!.toLowerCase()) ?? [];
      book.set(p.email!.toLowerCase(), p.key ? [...list, p.key] : list);
    },
  };
  return { keys, book, saved };
}

function mailOn(session: ZkSession, server: FakeZkMail, keys?: MailKeys) {
  const cacheStore = memoryCacheStore();
  return new MailStore({
    library: (options: LibraryOptions) => {
      const key = session.getUserKey();
      return key
        ? new ZkLibrary(key, options, { cacheStore, storage: memoryStorage() })
        : null;
    },
    server: server.client,
    userKey: () => session.getUserKey(),
    storage: memoryStorage(),
    delay: 0,
    keys,
  });
}

const settle = () => new Promise((r) => setTimeout(r, 30));

/** A vault with me@desk.test claimed. */
async function claimed(keys?: MailKeys) {
  const laptop = bed.device();
  const phrase = await laptop.create();
  const server = new FakeZkMail();
  const store = mailOn(laptop, server, keys);
  await store.load();
  await settle();
  await store.claimAddress("Me@desk.test");
  return { laptop, phrase, server, store };
}

describe("Mail in the vault", () => {
  test("a locked vault loads nothing", async () => {
    const store = mailOn(bed.device(), new FakeZkMail());
    expect(await store.load()).toBe("locked");
  });

  test("without mail on the server, .eml files in the vault become the inbox", async () => {
    const laptop = bed.device();
    await laptop.create();
    // What the Postbox Worker writes with the vault key
    await laptop
      .getVault()!
      .upload("inbox/2026/11/01JABC.eml", new TextEncoder().encode(PLAIN));
    const server = new FakeZkMail();
    server.enabled = false;
    const store = mailOn(laptop, server);
    expect(await store.load()).toBe("created");
    await settle();
    expect(store.getState().server).toBe("none");
    const [m] = listMessages(store.getState().box, "inbox");
    expect(m!.subject).toBe("Lunch on Friday?");
    expect((await store.read(m!.id))!.text).toContain("usual place");

    // Indexed once only
    expect(await store.indexVaultFiles()).toBe(0);
  });

  test("claiming an address makes its key here; ZK Store gets the public key and the private one wrapped", async () => {
    const { server, store } = await claimed();
    const status = store.getState().status!;
    expect(status.domains).toEqual(["desk.test"]);
    expect(status.addresses).toEqual([
      {
        address: "me@desk.test",
        canSend: true,
        fingerprint: expect.stringMatching(/^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/),
        open: true,
      },
    ]);
    const box = server.mailboxes.get("me@desk.test")!;
    expect(fromBase64(box.publicKey)).toHaveLength(32);
    // 12-byte IV + 32-byte key + 16-byte tag: wrapped, not the key itself
    expect(fromBase64(box.wrappedSecret)).toHaveLength(60);
    expect(store.sendAs()).toEqual(["me@desk.test"]);

    await expect(store.claimAddress("me@desk.test")).rejects.toThrow(
      "That address is taken",
    );
    await expect(store.claimAddress("me@elsewhere.test")).rejects.toThrow(
      "mail domains",
    );
  });

  test("mail to a claimed address is opened on the device and kept in the vault, on every device", async () => {
    const { laptop, phrase, server, store: a } = await claimed();
    await server.deliver("me@desk.test", PLAIN);
    await server.deliver("me@desk.test", REPLY);
    expect(await a.checkMail()).toBe(2);
    const inbox = listMessages(a.getState().box, "inbox");
    expect(inbox.map((m) => m.subject)).toEqual([
      "Re: Lunch on Friday?",
      "Lunch on Friday?",
    ]);
    expect(inbox[0]!.threadId).toBe(inbox[1]!.threadId);
    expect(inbox[1]!.remote).toEqual({
      address: "me@desk.test",
      id: "mail_0001",
    });
    // ZK Store keeps its sealed copies; checking again brings nothing twice
    expect(server.mailboxes.get("me@desk.test")!.messages).toHaveLength(2);
    expect(await a.checkMail()).toBe(0);
    expect(server.calls.at(-1)).toBe(
      "GET /mail/me%40desk.test/messages?folder=inbox&since=1790000001",
    );
    a.setFlags([inbox[1]!.id], { isStarred: true });
    await a.sync.saveNow();

    // Nothing readable reached the vault's storage
    for (const blob of bed.server.allBytes()) {
      expect(contains(blob, "Lunch")).toBe(false);
      expect(contains(blob, "ann@example.com")).toBe(false);
    }

    // Another device on the same vault opens the same address's key
    const phone = bed.device();
    await phone.unlock(phrase);
    const b = mailOn(phone, server);
    expect(await b.load()).toBe("loaded");
    await settle();
    expect(b.getState().status!.addresses[0]!.fingerprint).toBe(
      a.getState().status!.addresses[0]!.fingerprint,
    );
    const onPhone = listMessages(b.getState().box, "inbox");
    expect(onPhone).toHaveLength(2);
    expect(onPhone[1]!.isStarred).toBe(true);
    expect((await b.read(onPhone[0]!.id))!.text).toContain("Count me in.");

    // Mail that arrives later reaches the phone too
    await server.deliver(
      "me@desk.test",
      PLAIN.replace("lunch-1", "lunch-3").replace("Lunch on", "Dinner on"),
    );
    expect(await b.checkMail()).toBe(1);
    void laptop;
  });

  test("sending goes as one of your addresses, threaded, and keeps a copy in Sent", async () => {
    const { server, store } = await claimed();
    await server.deliver("me@desk.test", PLAIN);
    await store.checkMail();
    const [original] = listMessages(store.getState().box, "inbox");

    await store.send(
      {
        from: { name: "Me", address: "me@desk.test" },
        to: [{ name: null, address: "ann@example.com" }],
        cc: [],
        bcc: [{ name: null, address: "hidden@example.com" }],
        subject: "Re: Lunch on Friday?",
        text: "Yes!",
      },
      original,
    );
    expect(server.sent).toEqual([
      {
        from: "me@desk.test",
        fromName: "Me",
        to: ["ann@example.com"],
        cc: [],
        bcc: ["hidden@example.com"],
        subject: "Re: Lunch on Friday?",
        text: "Yes!",
        inReplyTo: "<lunch-1@example.com>",
        references: "<lunch-1@example.com>",
      },
    ]);

    const [sent] = listMessages(store.getState().box, "sent");
    expect(sent!.subject).toBe("Re: Lunch on Friday?");
    expect(sent!.threadId).toBe(original!.threadId);
    expect(sent!.fileId).not.toBeNull();
    expect(sent!.messageId).toBe("sent-2@provider.test");
    expect(sent!.remote).toEqual({ address: "me@desk.test", id: "mail_0002" });
    // ZK Store's own sent copy isn't fetched as new mail
    expect(await store.checkMail()).toBe(0);
  });

  test("sending is refused without an address of yours", async () => {
    const laptop = bed.device();
    await laptop.create();
    const store = mailOn(laptop, new FakeZkMail());
    await store.load();
    await settle();
    await expect(
      store.send({
        from: { name: null, address: "me@desk.test" },
        to: [{ name: null, address: "ann@example.com" }],
        cc: [],
        bcc: [],
        subject: "",
        text: "",
      }),
    ).rejects.toThrow("isn't one of your addresses");
  });

  test("deleting for good removes the vault file and ZK Store's copy", async () => {
    const { server, store } = await claimed();
    await server.deliver("me@desk.test", PLAIN);
    await store.checkMail();
    const [m] = listMessages(store.getState().box, "inbox");
    const before = bed.server.blobIds().length;
    await store.deleteForever([m!.id]);
    expect(bed.server.blobIds().length).toBeLessThan(before);
    expect(server.mailboxes.get("me@desk.test")!.messages).toHaveLength(0);
    expect(await store.read(m!.id)).toBeNull();
    // and it isn't picked up again
    expect(await store.indexVaultFiles()).toBe(0);
    expect(await store.checkMail()).toBe(0);
  });

  test("giving an address up keeps the mail already in the vault", async () => {
    const { server, store } = await claimed();
    await server.deliver("me@desk.test", PLAIN);
    await store.checkMail();
    await store.releaseAddress("me@desk.test");
    expect(server.mailboxes.size).toBe(0);
    expect(store.getState().status!.addresses).toEqual([]);
    expect(store.sendAs()).toEqual([]);
    expect(listMessages(store.getState().box, "inbox")).toHaveLength(1);
  });
});

describe("OpenPGP mail", () => {
  const outgoing = (to: string, bcc: string[] = []) => ({
    from: { name: null, address: "me@desk.test" },
    to: [{ name: null, address: to }],
    cc: [],
    bcc: bcc.map((address) => ({ name: null, address })),
    subject: "The secret recipe",
    text: "Two eggs, no sugar.",
  });

  async function setup() {
    const me = await newIdentityKeys();
    const ring = keyring(me);
    const { laptop, server, store } = await claimed(ring.keys);
    return { laptop, server, me, ring, store };
  }

  /** The message as the provider delivers it, from what Desk asked ZK Store to send. */
  const delivered = (req: SendRequest) =>
    buildEml({
      from: { name: null, address: req.from },
      to: req.to.map((address) => ({ name: null, address })),
      cc: [],
      bcc: [],
      subject: req.subject,
      text: req.text!,
    }).eml;

  test("mail to a contact with a Desk key goes encrypted (inline), and the Sent copy reads", async () => {
    const { server, ring, store } = await setup();
    const ann = await newIdentityKeys();
    ring.book.set("ann@example.com", [
      deskContactKey(publicKeyValue(ann.publicJwk)),
    ]);
    expect(
      await store.missingKeys(["ann@example.com", "bob@example.com"]),
    ).toEqual(["bob@example.com"]);

    await store.send(outgoing("ann@example.com"), undefined, { encrypt: true });
    const req = server.sent[0]!;
    expect(req.text).toContain("-----BEGIN PGP MESSAGE-----");
    expect(req.text).not.toContain("Two eggs");
    // ZK Store sends the parts of a message, so the subject can't be hidden
    expect(req.subject).toBe("The secret recipe");
    // The vault's Sent copy is what went out, under a transfer encoding
    const [sentFirst] = listMessages(store.getState().box, "sent");
    expect(
      new TextDecoder().decode((await store.readRaw(sentFirst!.id))!),
    ).toContain("Content-Transfer-Encoding: base64");

    const [sent] = listMessages(store.getState().box, "sent");
    expect(sent!.pgp).toBe("encrypted");
    expect(sent!.subject).toBe("The secret recipe");
    const opened = await store.open(sent!.id);
    expect(opened!.mail.text).toContain("Two eggs");
    expect(opened!.security.signature?.status).toBe("good");

    // The vault holds only ciphertext of it, as for everything else
    for (const blob of bed.server.allBytes())
      expect(contains(blob, "Two eggs")).toBe(false);

    // Ann, with her own Desk key, reads it and sees who signed it
    const annRing = keyring(ann);
    annRing.book.set("me@desk.test", []);
    const annDevice = bed.device();
    await annDevice.create();
    const annStore = mailOn(annDevice, new FakeZkMail(), annRing.keys);
    await annStore.load();
    await settle();
    await annStore.importFiles([new File([delivered(req)], "m.eml")]);
    const [got] = listMessages(annStore.getState().box, "inbox");
    expect(got!.pgp).toBe("encrypted");
    expect(got!.subject).toBe("The secret recipe");
    expect(got!.text).toContain("Two eggs");
    const read = await annStore.open(got!.id);
    // Signed, but with no Autocrypt header (ZK Store's send can't add one)
    // Ann has no key to check it with until she adds mine in Contacts
    expect(read!.security.signature?.status).toBe("unknown");
    expect(read!.security.autocrypt).toBeNull();
  });

  test("encrypting is refused when someone has no key, naming them", async () => {
    const { server, store } = await setup();
    await expect(
      store.send(outgoing("bob@example.com"), undefined, { encrypt: true }),
    ).rejects.toThrow("no key for bob@example.com");
    expect(server.sent).toHaveLength(0);
  });

  test("plain mail goes as plain text", async () => {
    const { server, store } = await setup();
    await store.send(outgoing("bob@example.com"));
    expect(server.sent[0]!.text).toBe("Two eggs, no sugar.");
    expect(server.sent[0]!.subject).toBe("The secret recipe");
    const [sent] = listMessages(store.getState().box, "sent");
    expect(sent!.pgp).toBeUndefined();
  });

  test("a sender's different key isn't swapped in silently", async () => {
    const { ring, store } = await setup();
    const other = await newIdentityKeys();
    const { deskPgpKey, certContactKey } = await import("../pgp");
    const old = await deskPgpKey(other, [{ email: "ann@example.com" }]);
    ring.book.set("ann@example.com", [certContactKey(old.toPublic())]);
    const fresh = await deskPgpKey(await newIdentityKeys(), [
      { email: "ann@example.com" },
    ]);
    const security = {
      encrypted: false,
      undecryptable: null,
      signature: null,
      autocrypt: fresh.toPublic(),
    };
    expect(await store.learnKey("ann@example.com", "Ann", security)).toBe(
      "changed",
    );
    expect(ring.saved).toHaveLength(0);
    expect(
      await store.learnKey("ann@example.com", "Ann", security, {
        replace: true,
      }),
    ).toBe("saved");
    expect(await store.learnKey("zed@example.com", "Zed", security)).toBe(
      "stranger",
    );
  });
});

describe("MailServer client", () => {
  test("a server without mail answers null; calls carry the vault token", async () => {
    const calls: string[] = [];
    const server = new MailServer({
      baseUrl: () => "https://zk.test",
      auth: () => ({ Authorization: "Bearer t" }),
      fetch: async (url, init) => {
        calls.push(
          `${init?.method} ${url} ${(init?.headers as Record<string, string>).Authorization}`,
        );
        return url.endsWith("/mail/mailboxes")
          ? new Response("", { status: 404 })
          : Response.json({
              messages: [
                {
                  id: "m1",
                  folder: "inbox",
                  at: 1790000000,
                  size: 9,
                  meta: "",
                },
              ],
            });
      },
    });
    expect(await server.mailboxes()).toBeNull();
    expect(
      await server.list("me@desk.test", {
        folder: "inbox",
        since: 1790000000500,
      }),
    ).toEqual([{ id: "m1", folder: "inbox", at: 1790000000000, size: 9 }]);
    expect(calls).toEqual([
      "GET https://zk.test/mail/mailboxes Bearer t",
      "GET https://zk.test/mail/me%40desk.test/messages?folder=inbox&since=1790000000 Bearer t",
    ]);
  });

  test("errors carry the server's message", async () => {
    const server = new MailServer({
      baseUrl: () => "",
      auth: () => ({}),
      fetch: async () =>
        Response.json({ error: "That address is taken" }, { status: 409 }),
    });
    await expect(server.claim("a@b.c", "", "")).rejects.toThrow(
      "That address is taken",
    );
  });
});
