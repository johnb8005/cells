import { describe, expect, test } from "bun:test";
import * as wasm from "@nexys/zk-store-crypto";
import {
  fingerprint,
  mailboxPublicKey,
  newMailboxKey,
  openSealed,
  seal,
} from "../seal";

// ZK Store's own sealed boxes (the Rust crate, built to WASM): what the
// server seals inbound mail with
wasm.initSync({
  module: await Bun.file(
    require.resolve("@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm"),
  ).arrayBuffer(),
});

const text = (s: string) => new TextEncoder().encode(s);
const read = (b: Uint8Array) => new TextDecoder().decode(b);

describe("sealed boxes", () => {
  test("opens what ZK Store seals, and ZK Store opens ours", async () => {
    const { secret, publicKey } = await newMailboxKey();
    expect(secret).toHaveLength(32);
    expect(Array.from(wasm.sealPublicKey(secret))).toEqual(
      Array.from(publicKey),
    );
    const fromServer = wasm.seal(
      text("From: ann@example.com\r\n\r\nhi"),
      publicKey,
    );
    expect(read(await openSealed(secret, fromServer))).toContain("hi");
    const ours = await seal(publicKey, text("hello"));
    expect(read(wasm.openSealed(ours, secret))).toBe("hello");
  });

  test("a key ZK Store made works here too", async () => {
    const secret = wasm.generateSealSecret();
    const publicKey = await mailboxPublicKey(secret);
    expect(Array.from(publicKey)).toEqual(
      Array.from(wasm.sealPublicKey(secret)),
    );
    const box = await seal(publicKey, text("x"));
    expect(read(await openSealed(secret, box))).toBe("x");
  });

  test("only its own key opens a box, and a changed box doesn't open", async () => {
    const a = await newMailboxKey();
    const b = await newMailboxKey();
    const box = await seal(a.publicKey, text("secret"));
    await expect(openSealed(b.secret, box)).rejects.toThrow();
    const tampered = box.slice();
    tampered[tampered.length - 1]! ^= 1;
    await expect(openSealed(a.secret, tampered)).rejects.toThrow();
    await expect(openSealed(a.secret, box.slice(0, 40))).rejects.toThrow(
      "Not a sealed box",
    );
  });

  test("fingerprints are short and stable", async () => {
    const { publicKey } = await newMailboxKey();
    expect(await fingerprint(publicKey)).toMatch(
      /^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/,
    );
    expect(await fingerprint(publicKey)).toBe(await fingerprint(publicKey));
  });
});
