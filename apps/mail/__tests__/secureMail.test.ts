import { describe, expect, test } from "bun:test";
import * as openpgp from "openpgp";
import {
  deskContactKey,
  newIdentityKeys,
  publicKeyValue,
} from "@desk/people/identity";
import {
  certContactKey,
  deskPgpKey,
  deskPublicPackets,
  DESK_PGP_CREATED,
  encryptionTarget,
  pointOf,
  readCert,
  sameKey,
} from "../pgp";
import {
  buildSecureEml,
  contentType,
  fromLatin1,
  latin1,
  openMail,
  splitMultipart,
} from "../secureMail";
import type { OutgoingMail } from "../mime";
import {
  ADA_DESK_KEY,
  GPG_CLEARSIGNED,
  GPG_INLINE,
  GPG_MIME,
  GPG_SIGNED_PART,
  GPG_SIGNED_SIG,
  GRACE_PUBLIC,
} from "./pgpFixtures";

const enc = (s: string) => new TextEncoder().encode(s);
const ada = () =>
  deskPgpKey(ADA_DESK_KEY, [{ name: "Ada", email: "ada@example.com" }]);
const deskKeyOf = (jwk: JsonWebKey) => deskContactKey(publicKeyValue(jwk));

const mail = (over: Partial<OutgoingMail> = {}): OutgoingMail => ({
  from: { name: "Ada", address: "ada@example.com" },
  to: [{ name: "Bob", address: "bob@example.com" }],
  cc: [],
  bcc: [],
  subject: "Plans for Tuesday",
  text: "Hello Bob,\nmeet at 5.\n",
  ...over,
});

describe("your Desk key as an OpenPGP key", () => {
  test("the primary key is the Desk key itself, at a fixed date", async () => {
    const key = await ada();
    expect(key.keyPacket.created.getTime()).toBe(DESK_PGP_CREATED.getTime());
    const Q = (key.keyPacket.publicParams as { Q: Uint8Array }).Q;
    expect([...Q]).toEqual([...pointOf(ADA_DESK_KEY.publicJwk)]);
    expect(key.subkeys).toHaveLength(1);
    await key.getEncryptionKey(); // a valid, bound encryption subkey
    await key.getSigningKey();
  });

  test("same fingerprint whatever the addresses, on any device", async () => {
    const a = await ada();
    const b = await deskPgpKey(ADA_DESK_KEY, [
      { email: "ada@other.org" },
      { name: "A" },
    ]);
    expect(b.getFingerprint()).toBe(a.getFingerprint());
    expect(b.subkeys[0]!.getFingerprint()).toBe(a.subkeys[0]!.getFingerprint());
  });

  test("anyone with the Desk public key works out the same OpenPGP key", async () => {
    const key = await ada();
    const { primary, encryption } = await deskPublicPackets(
      pointOf(ADA_DESK_KEY.publicJwk),
    );
    expect(primary.getFingerprint()).toBe(key.getFingerprint());
    expect(encryption.getFingerprint()).toBe(key.subkeys[0]!.getFingerprint());
    const target = await encryptionTarget([deskKeyOf(ADA_DESK_KEY.publicJwk)]);
    expect(target?.kind).toBe("desk");
    expect(target?.fingerprint).toBe(key.getFingerprint());
  });

  test("bad user IDs are dropped, not fatal", async () => {
    const key = await deskPgpKey(ADA_DESK_KEY, [{ email: "not an address" }]);
    expect(key.users[0]!.userID?.name).toBe("Desk");
  });

  test("a contact's OpenPGP key wins over their Desk key", async () => {
    const grace = await readCert(GRACE_PUBLIC);
    const target = await encryptionTarget([
      deskKeyOf(ADA_DESK_KEY.publicJwk),
      { value: GRACE_PUBLIC, mediaType: "application/pgp-keys" },
    ]);
    expect(target?.kind).toBe("pgp");
    expect(target?.fingerprint).toBe(grace!.getFingerprint());
    expect(await encryptionTarget([{ value: "ssh-ed25519 AAAA" }])).toBeNull();
  });

  test("sameKey matches a signer to a contact's Desk key or OpenPGP key", async () => {
    const key = (await ada()).toPublic();
    expect(await sameKey(key, deskKeyOf(ADA_DESK_KEY.publicJwk))).toBe(true);
    expect(await sameKey(key, certContactKey(key))).toBe(true);
    const other = await newIdentityKeys();
    expect(await sameKey(key, deskKeyOf(other.publicJwk))).toBe(false);
  });
});

describe("Desk to Desk", () => {
  test("encrypted to a Desk key only, read by its owner, signature checks", async () => {
    const sender = await ada();
    const bobKeys = await newIdentityKeys();
    const bob = await deskPgpKey(bobKeys, [{ email: "bob@example.com" }]);
    const target = await encryptionTarget([deskKeyOf(bobKeys.publicJwk)]);
    const { eml, plain } = await buildSecureEml(mail(), {
      self: sender,
      recipients: [{ packet: target!.packet }],
    });
    expect(eml).toContain("Subject: ...");
    expect(eml).not.toContain("Plans for Tuesday");
    expect(eml).not.toContain("meet at 5");
    expect(eml).toContain(
      'multipart/encrypted; protocol="application/pgp-encrypted"',
    );
    expect(eml).toMatch(
      /^Autocrypt: addr=ada@example.com; prefer-encrypt=mutual; keydata=/m,
    );
    expect(plain).toContain("Subject: Plans for Tuesday");

    // Bob has no key for Ada yet: the Autocrypt header is enough to check it
    const opened = await openMail(enc(eml), {
      self: bob,
      keysFor: async () => [],
    });
    expect(opened.security.encrypted).toBe(true);
    expect(opened.security.undecryptable).toBeNull();
    expect(opened.mail.subject).toBe("Plans for Tuesday");
    expect(opened.mail.text?.trim()).toBe("Hello Bob,\nmeet at 5.");
    expect(opened.mail.from.address).toBe("ada@example.com");
    expect(opened.mail.attachments).toHaveLength(0);
    expect(opened.security.signature?.status).toBe("good");
    expect(opened.security.autocrypt?.getFingerprint()).toBe(
      sender.getFingerprint(),
    );
    expect(
      await sameKey(
        opened.security.signature!.signer!,
        deskKeyOf(ADA_DESK_KEY.publicJwk),
      ),
    ).toBe(true);

    // The sender can read their own Sent copy
    const mine = await openMail(enc(eml), {
      self: sender,
      keysFor: async () => [],
    });
    expect(mine.mail.subject).toBe("Plans for Tuesday");
  });

  test("someone else's key can't open it", async () => {
    const bobKeys = await newIdentityKeys();
    const eve = await deskPgpKey(await newIdentityKeys(), [
      { email: "eve@example.com" },
    ]);
    const target = await encryptionTarget([deskKeyOf(bobKeys.publicJwk)]);
    const { eml } = await buildSecureEml(mail(), {
      self: await ada(),
      recipients: [{ packet: target!.packet }],
    });
    const opened = await openMail(enc(eml), {
      self: eve,
      keysFor: async () => [],
    });
    expect(opened.security.encrypted).toBe(true);
    expect(opened.security.undecryptable).toContain("key you don't have");
    expect(opened.mail.text ?? "").not.toContain("meet at 5");
  });

  test("locked vault: says so instead of failing", async () => {
    const bobKeys = await newIdentityKeys();
    const target = await encryptionTarget([deskKeyOf(bobKeys.publicJwk)]);
    const { eml } = await buildSecureEml(mail(), {
      self: await ada(),
      recipients: [{ packet: target!.packet }],
    });
    const opened = await openMail(enc(eml), {
      self: null,
      keysFor: async () => [],
    });
    expect(opened.security.undecryptable).toContain("Open your vault");
  });

  test("Bcc recipients aren't named in the message", async () => {
    const bobKeys = await newIdentityKeys();
    const carolKeys = await newIdentityKeys();
    const carol = await deskPgpKey(carolKeys, [{ email: "carol@example.com" }]);
    const bob = await encryptionTarget([deskKeyOf(bobKeys.publicJwk)]);
    const hidden = await encryptionTarget([deskKeyOf(carolKeys.publicJwk)]);
    const { eml } = await buildSecureEml(
      mail({ bcc: [{ name: null, address: "carol@example.com" }] }),
      {
        self: await ada(),
        recipients: [
          { packet: bob!.packet },
          { packet: hidden!.packet, hidden: true },
        ],
      },
    );
    const armored =
      /-----BEGIN PGP MESSAGE-----[\s\S]*?-----END PGP MESSAGE-----/.exec(
        eml,
      )![0];
    const msg = await openpgp.readMessage({ armoredMessage: armored });
    const ids = msg.getEncryptionKeyIDs().map((k) => k.toHex());
    expect(ids).toContain(bob!.packet.getKeyID().toHex());
    expect(ids).not.toContain(hidden!.packet.getKeyID().toHex());
    expect(ids).toContain("0000000000000000");
    // Carol still reads it
    const opened = await openMail(enc(eml), {
      self: carol,
      keysFor: async () => [],
    });
    expect(opened.mail.subject).toBe("Plans for Tuesday");
  });

  test("in the clear when there are no keys, with Autocrypt", async () => {
    const { eml } = await buildSecureEml(mail(), {
      self: await ada(),
      recipients: null,
    });
    expect(eml).toContain("Subject: Plans for Tuesday");
    expect(eml).toContain("Autocrypt: addr=ada@example.com");
    const opened = await openMail(enc(eml), {
      self: null,
      keysFor: async () => [],
    });
    expect(opened.security.encrypted).toBe(false);
    expect(opened.security.autocrypt?.getFingerprint()).toBe(
      (await ada()).getFingerprint(),
    );
  });

  test("an Autocrypt header for another address is ignored", async () => {
    const { eml } = await buildSecureEml(mail(), {
      self: await ada(),
      recipients: null,
    });
    const forged = eml.replace(
      "From: Ada <ada@example.com>",
      "From: Mallory <mallory@example.com>",
    );
    const opened = await openMail(enc(forged), {
      self: null,
      keysFor: async () => [],
    });
    expect(opened.security.autocrypt).toBeNull();
  });
});

const headers = [
  "From: Grace <grace@example.org>",
  "To: Ada <ada@example.com>",
  "Subject: From GnuPG",
  "Date: Fri, 04 Dec 2026 10:00:00 +0000",
  "Message-ID: <gpg-1@example.org>",
  "MIME-Version: 1.0",
];

describe("mail from GnuPG", () => {
  const grace = async () => [(await readCert(GRACE_PUBLIC))!];

  test("inline encrypted and signed", async () => {
    const eml = [
      ...headers,
      "Content-Type: text/plain; charset=utf-8",
      "",
      GPG_INLINE,
    ].join("\r\n");
    const opened = await openMail(enc(eml), {
      self: await ada(),
      keysFor: grace,
    });
    expect(opened.security.encrypted).toBe(true);
    expect(opened.mail.text).toContain("the launch is on Tuesday.");
    expect(opened.mail.text).not.toContain("BEGIN PGP");
    expect(opened.security.signature?.status).toBe("good");
  });

  test("PGP/MIME encrypted and signed", async () => {
    const eml = [
      ...headers,
      'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="b1"',
      "",
      "--b1",
      "Content-Type: application/pgp-encrypted",
      "",
      "Version: 1",
      "--b1",
      "Content-Type: application/octet-stream",
      "",
      GPG_MIME.trim(),
      "--b1--",
      "",
    ].join("\r\n");
    const opened = await openMail(enc(eml), {
      self: await ada(),
      keysFor: grace,
    });
    expect(opened.mail.text?.trim()).toBe("PGP/MIME from GnuPG works.");
    expect(opened.mail.subject).toBe("From GnuPG");
    expect(opened.security.signature?.status).toBe("good");
    // Without Grace's key, the signature can't be checked (not "bad")
    const unknown = await openMail(enc(eml), {
      self: await ada(),
      keysFor: async () => [],
    });
    expect(unknown.security.signature?.status).toBe("unknown");
  });

  test("PGP/MIME signed: checked, and tampering shows", async () => {
    const eml = (part: string) =>
      [
        ...headers,
        'Content-Type: multipart/signed; micalg=pgp-sha512; protocol="application/pgp-signature"; boundary="s1"',
        "",
        "--s1",
        // The part ends in CRLF; the CRLF after it belongs to the boundary (RFC 2046)
        part,
        `--s1`,
        'Content-Type: application/pgp-signature; name="signature.asc"',
        "",
        GPG_SIGNED_SIG.trim(),
        "--s1--",
        "",
      ].join("\r\n");
    const good = await openMail(enc(eml(GPG_SIGNED_PART)), {
      self: null,
      keysFor: grace,
    });
    expect(good.mail.text?.trim()).toBe("Signed, not sealed.");
    expect(good.mail.attachments).toHaveLength(0);
    expect(good.security.encrypted).toBe(false);
    expect(good.security.signature?.status).toBe("good");
    const bad = await openMail(
      enc(eml(GPG_SIGNED_PART.replace("not", "now"))),
      {
        self: null,
        keysFor: grace,
      },
    );
    expect(bad.security.signature?.status).toBe("bad");
  });

  test("clear-signed inline text", async () => {
    const eml = [
      ...headers,
      "Content-Type: text/plain",
      "",
      GPG_CLEARSIGNED,
    ].join("\r\n");
    const opened = await openMail(enc(eml), { self: null, keysFor: grace });
    expect(opened.mail.text?.trim()).toBe("Signed in the clear.");
    expect(opened.security.signature?.status).toBe("good");
  });

  test("ordinary mail passes through untouched", async () => {
    const eml = [...headers, "Content-Type: text/plain", "", "Just text."].join(
      "\r\n",
    );
    const opened = await openMail(enc(eml), {
      self: await ada(),
      keysFor: grace,
    });
    expect(opened.security).toEqual({
      encrypted: false,
      undecryptable: null,
      signature: null,
      autocrypt: null,
    });
    expect(opened.mail.text?.trim()).toBe("Just text.");
  });
});

describe("MIME helpers", () => {
  test("content type parameters", () => {
    expect(
      contentType(
        'multipart/signed; micalg="pgp-sha256"; protocol="application/pgp-signature"; boundary=abc',
      ),
    ).toEqual({
      type: "multipart/signed",
      params: {
        micalg: "pgp-sha256",
        protocol: "application/pgp-signature",
        boundary: "abc",
      },
    });
  });

  test("multipart parts are kept byte for byte", () => {
    const body =
      "pre\r\n--b\r\nA: 1\r\n\r\nx\r\n\r\n--b\r\n\r\ny\r\n--b--\r\nepilogue";
    expect(splitMultipart(body, "b")).toEqual(["A: 1\r\n\r\nx\r\n", "\r\ny"]);
  });

  test("latin1 round trip", () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(latin1(bytes).length).toBe(256);
    expect([...fromLatin1(latin1(bytes))]).toEqual([...bytes]);
  });
});
