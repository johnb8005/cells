import { beforeEach, describe, expect, test } from "bun:test";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { ZkLibrary, type LibraryOptions } from "@desk/zk/zkLibrary";
import type { ZkSession } from "@desk/zk/zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import { listMessages } from "../mailbox";
import {
  MailServer,
  MailServerError,
  type InboxItem,
  type MailStatus,
  type SendRequest,
  type SendResult,
} from "../mailServer";
import { MailStore, type MailKeys } from "../mailStore";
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

/** ZK Store's mail endpoints, in memory: what docs/MAIL_ZK_STORE.md describes. */
class FakeMailServer extends MailServer {
  enabled = true;
  publicKey: string | null = null;
  sending = false;
  addresses: { address: string; canSend: boolean }[] = [];
  inbox: { item: InboxItem; sealed: Uint8Array }[] = [];
  sent: SendRequest[] = [];
  keySets = 0;
  private seq = 0;

  constructor() {
    super({
      baseUrl: () => "",
      auth: () => ({}),
      fetch: async () => new Response(null, { status: 500 }),
    });
  }

  private now(): MailStatus {
    return {
      publicKey: this.publicKey,
      algorithm: this.publicKey ? "X25519-HKDF-SHA256-AES256GCM" : null,
      addresses: this.addresses,
      sending: this.sending,
      waiting: this.inbox.length,
    };
  }

  /** The receiving side: seal to the vault's public key and keep it. */
  async deliver(eml: string) {
    if (!this.publicKey) throw new Error("no key");
    const sealed = await seal(
      fromBase64(this.publicKey),
      new TextEncoder().encode(eml),
    );
    const id = `01J${String(++this.seq).padStart(4, "0")}`;
    this.inbox.push({
      item: {
        id,
        size: sealed.byteLength,
        receivedAt: Date.UTC(2026, 10, 26, 12, this.seq),
      },
      sealed,
    });
  }

  override async status() {
    return this.enabled ? this.now() : null;
  }
  override async setKey(publicKey: Uint8Array) {
    if (this.publicKey)
      throw new MailServerError("A mail key is already set", 409);
    this.keySets++;
    this.publicKey = btoa(String.fromCharCode(...publicKey));
    return this.now();
  }
  override async listInbox(after?: string) {
    return {
      items: this.inbox
        .map((x) => x.item)
        .filter((i) => !after || i.id > after),
      next: null,
    };
  }
  override async getSealed(id: string) {
    const found = this.inbox.find((x) => x.item.id === id);
    if (!found) throw new MailServerError("gone", 404);
    return found.sealed;
  }
  override async ack(id: string) {
    this.inbox = this.inbox.filter((x) => x.item.id !== id);
  }
  override async send(request: SendRequest): Promise<SendResult> {
    this.sent.push(request);
    return {
      messageId: "x",
      delivered: request.recipients,
      queued: [],
      permanentBounces: [],
    };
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

function mailOn(session: ZkSession, server: MailServer, keys?: MailKeys) {
  const cacheStore = memoryCacheStore();
  return new MailStore({
    library: (options: LibraryOptions) => {
      const key = session.getUserKey();
      return key
        ? new ZkLibrary(key, options, { cacheStore, storage: memoryStorage() })
        : null;
    },
    server,
    storage: memoryStorage(),
    delay: 0,
    keys,
  });
}

const settle = () => new Promise((r) => setTimeout(r, 30));

describe("Mail in the vault", () => {
  test("a locked vault loads nothing", async () => {
    const store = mailOn(bed.device(), new FakeMailServer());
    expect(await store.load()).toBe("locked");
  });

  test("without mail on the server, .eml files in the vault become the inbox", async () => {
    const laptop = bed.device();
    await laptop.create();
    // What the Postbox Worker writes with the vault key
    await laptop
      .getVault()!
      .upload("inbox/2026/11/01JABC.eml", new TextEncoder().encode(PLAIN));
    const server = new FakeMailServer();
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

  test("sealed mail is opened on the device, kept in the vault, then dropped from the inbox", async () => {
    const laptop = bed.device();
    const phrase = await laptop.create();
    const server = new FakeMailServer();
    const a = mailOn(laptop, server);
    await a.load();
    await settle();
    expect(server.publicKey).not.toBeNull();
    expect(a.getState().keyFingerprint).toMatch(/^[0-9a-f-]{19}$/);

    await server.deliver(PLAIN);
    await server.deliver(REPLY);
    expect(await a.checkMail()).toBe(2);
    expect(server.inbox).toHaveLength(0);
    const inbox = listMessages(a.getState().box, "inbox");
    expect(inbox.map((m) => m.subject)).toEqual([
      "Re: Lunch on Friday?",
      "Lunch on Friday?",
    ]);
    expect(inbox[0]!.threadId).toBe(inbox[1]!.threadId);
    a.setFlags([inbox[1]!.id], { isStarred: true });
    await a.sync.saveNow();

    // Nothing readable reached ZK Store
    for (const blob of bed.server.allBytes()) {
      expect(contains(blob, "Lunch")).toBe(false);
      expect(contains(blob, "ann@example.com")).toBe(false);
    }

    // Another device on the same vault: same mail, same key, no new one made
    const phone = bed.device();
    await phone.unlock(phrase);
    const b = mailOn(phone, server);
    expect(await b.load()).toBe("loaded");
    await settle();
    expect(server.keySets).toBe(1);
    expect(b.getState().keyFingerprint).toBe(a.getState().keyFingerprint);
    const onPhone = listMessages(b.getState().box, "inbox");
    expect(onPhone).toHaveLength(2);
    expect(onPhone[1]!.isStarred).toBe(true);
    expect((await b.read(onPhone[0]!.id))!.text).toContain("Count me in.");

    // Mail that arrives later reaches the phone too
    await server.deliver(
      PLAIN.replace("lunch-1", "lunch-3").replace("Lunch on", "Dinner on"),
    );
    expect(await b.checkMail()).toBe(1);
  });

  test("sending hands the built message to the relay and keeps a copy in Sent", async () => {
    const laptop = bed.device();
    await laptop.create();
    const server = new FakeMailServer();
    server.sending = true;
    server.addresses = [{ address: "me@desk.test", canSend: true }];
    const store = mailOn(laptop, server);
    await store.load();
    await settle();
    await server.deliver(PLAIN);
    await store.checkMail();
    const [original] = listMessages(store.getState().box, "inbox");

    expect(store.sendAs()).toEqual(["me@desk.test"]);
    await store.send(
      {
        from: { name: null, address: "me@desk.test" },
        to: [{ name: null, address: "ann@example.com" }],
        cc: [],
        bcc: [{ name: null, address: "hidden@example.com" }],
        subject: "Re: Lunch on Friday?",
        text: "Yes!",
      },
      original,
    );
    const [req] = server.sent;
    expect(req!.from).toBe("me@desk.test");
    expect(req!.recipients).toEqual(["ann@example.com", "hidden@example.com"]);
    expect(req!.eml).toContain("In-Reply-To: <lunch-1@example.com>");
    expect(req!.eml).not.toContain("hidden@example.com");

    const [sent] = listMessages(store.getState().box, "sent");
    expect(sent!.subject).toBe("Re: Lunch on Friday?");
    expect(sent!.threadId).toBe(original!.threadId);
    expect(sent!.fileId).not.toBeNull();
  });

  test("sending is refused when the server can't relay", async () => {
    const laptop = bed.device();
    await laptop.create();
    const store = mailOn(laptop, new FakeMailServer());
    await store.load();
    await settle();
    await expect(
      store.send({
        from: { name: null, address: "me@desk.test" },
        to: [],
        cc: [],
        bcc: [],
        subject: "",
        text: "",
      }),
    ).rejects.toThrow("Sending isn't set up");
  });

  test("deleting for good removes the vault file", async () => {
    const laptop = bed.device();
    await laptop.create();
    const server = new FakeMailServer();
    const store = mailOn(laptop, server);
    await store.load();
    await settle();
    await server.deliver(PLAIN);
    await store.checkMail();
    const [m] = listMessages(store.getState().box, "inbox");
    const before = bed.server.blobIds().length;
    await store.deleteForever([m!.id]);
    expect(bed.server.blobIds().length).toBeLessThan(before);
    expect(await store.read(m!.id)).toBeNull();
    // and it isn't picked up again from the vault
    expect(await store.indexVaultFiles()).toBe(0);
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
    const laptop = bed.device();
    await laptop.create();
    const server = new FakeMailServer();
    server.sending = true;
    server.addresses = [{ address: "me@desk.test", canSend: true }];
    const me = await newIdentityKeys();
    const ring = keyring(me);
    const store = mailOn(laptop, server, ring.keys);
    await store.load();
    await settle();
    return { laptop, server, me, ring, store };
  }

  test("mail to a contact with a Desk key goes encrypted, and the Sent copy reads", async () => {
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
    expect(req.eml).toContain("multipart/encrypted");
    expect(req.eml).not.toContain("secret recipe");
    expect(req.eml).not.toContain("Two eggs");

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
    const annStore = mailOn(annDevice, new FakeMailServer(), annRing.keys);
    await annStore.load();
    await settle();
    await annStore.importFiles([new File([req.eml], "m.eml")]);
    const [got] = listMessages(annStore.getState().box, "inbox");
    expect(got!.pgp).toBe("encrypted");
    expect(got!.subject).toBe("The secret recipe");
    expect(got!.text).toContain("Two eggs");
    const read = await annStore.open(got!.id);
    // First message: signed by a key Contacts doesn't have yet...
    expect(await annStore.trust("me@desk.test", read!.security)).toBe(
      "unverified",
    );
    // ...which it learns from the Autocrypt header, so the next one is verified
    expect(await annStore.learnKey("me@desk.test", null, read!.security)).toBe(
      "saved",
    );
    expect(await annStore.trust("me@desk.test", read!.security)).toBe(
      "verified",
    );
    expect(await annStore.learnKey("me@desk.test", null, read!.security)).toBe(
      "known",
    );
    // And Ann can now write back encrypted
    expect(await annStore.missingKeys(["me@desk.test"])).toEqual([]);
  });

  test("encrypting is refused when someone has no key, naming them", async () => {
    const { server, store } = await setup();
    await expect(
      store.send(outgoing("bob@example.com"), undefined, { encrypt: true }),
    ).rejects.toThrow("no key for bob@example.com");
    expect(server.sent).toHaveLength(0);
  });

  test("plain mail still carries your key (Autocrypt)", async () => {
    const { server, store } = await setup();
    await store.send(outgoing("bob@example.com"));
    expect(server.sent[0]!.eml).toContain("Autocrypt: addr=me@desk.test");
    expect(server.sent[0]!.eml).toContain("Subject: The secret recipe");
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
        return url.endsWith("/vault/mail")
          ? new Response("", { status: 404 })
          : Response.json({ items: [], next: null });
      },
    });
    expect(await server.status()).toBeNull();
    expect(await server.listInbox("01A", 10)).toEqual({
      items: [],
      next: null,
    });
    expect(calls).toEqual([
      "GET https://zk.test/vault/mail Bearer t",
      "GET https://zk.test/vault/mail/inbox?limit=10&after=01A Bearer t",
    ]);
  });

  test("errors carry the server's message", async () => {
    const server = new MailServer({
      baseUrl: () => "",
      auth: () => ({}),
      fetch: async () =>
        Response.json({ error: "Address is taken" }, { status: 409 }),
    });
    await expect(server.addAddress("a@b.c")).rejects.toThrow(
      "Address is taken",
    );
  });
});
