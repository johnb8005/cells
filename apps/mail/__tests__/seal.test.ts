import { describe, expect, test } from "bun:test";
import {
  exportMailKey,
  fingerprint,
  generateMailKey,
  importMailKey,
  open,
  seal,
} from "../seal";

const text = new TextEncoder().encode("Subject: hi\r\n\r\nsecret body");

describe("sealed envelopes", () => {
  test("only the recipient's private key opens one", async () => {
    const me = await generateMailKey();
    const envelope = await seal(me.publicKey, text);
    expect(new TextDecoder().decode(envelope.slice(0, 4))).toBe("ZKM1");
    expect(new TextDecoder().decode(envelope)).not.toContain("secret body");
    expect(new TextDecoder().decode(await open(me, envelope))).toBe(
      "Subject: hi\r\n\r\nsecret body",
    );

    const someoneElse = await generateMailKey();
    await expect(open(someoneElse, envelope)).rejects.toThrow();
  });

  test("tampering is caught", async () => {
    const me = await generateMailKey();
    const envelope = await seal(me.publicKey, text);
    const flipped = envelope.slice();
    flipped[flipped.length - 20]! ^= 1;
    await expect(open(me, flipped)).rejects.toThrow();
    const header = envelope.slice();
    header[10]! ^= 1; // the ephemeral key is authenticated too
    await expect(open(me, header)).rejects.toThrow();
    await expect(open(me, new Uint8Array(10))).rejects.toThrow(
      "Not a sealed mail envelope",
    );
  });

  test("the key survives being stored in the vault", async () => {
    const me = await generateMailKey();
    const stored = JSON.parse(JSON.stringify(await exportMailKey(me)));
    const back = await importMailKey(stored);
    const envelope = await seal(me.publicKey, text);
    expect(new TextDecoder().decode(await open(back, envelope))).toContain(
      "secret body",
    );
    expect(await fingerprint(back.publicKey)).toBe(
      await fingerprint(me.publicKey),
    );
    expect(await fingerprint(me.publicKey)).toMatch(
      /^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/,
    );
  });
});
