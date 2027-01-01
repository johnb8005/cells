import { describe, expect, test } from "bun:test";
import { encode } from "uqr";
import { newIdentityKeys, publicKeyValue } from "@desk/people/identity";
import { HELLO_PREFIX, helloHash, helloLink, parseHello } from "../hello";
import { emptyChat, mergeChats, parseChat, serializeChat } from "../chat";
import { deskHashOf } from "../QrScanner";

const SHARE = `#share:0123456789abcdef0123456789abcdef:${"A".repeat(43)}`;

async function card(name = "Ada Lovelace") {
  const keys = await newIdentityKeys();
  return { name, publicKey: publicKeyValue(keys.publicJwk), shareHash: SHARE };
}

describe("profile links", () => {
  test("round-trip name, key and conversation", async () => {
    const c = await card("Zoë Ångström 🌟");
    const parsed = parseHello(helloHash(c));
    expect(parsed).toEqual(c);
  });

  test("the link opens Messages with everything after the #", async () => {
    const link = helloLink(await card(), "https://desk.example/messages");
    expect(
      link.startsWith(`https://desk.example/messages${HELLO_PREFIX}1.`),
    ).toBe(true);
    expect(parseHello(link.slice(link.indexOf("#")))?.name).toBe(
      "Ada Lovelace",
    );
  });

  test("short enough for a QR code a phone reads at arm's length", async () => {
    const link = helloLink(
      await card("Alexandra Constantinople-Smith"),
      "https://desk.nexys.io/messages",
    );
    expect(link.length).toBeLessThan(300);
    // Version 13 or lower: 69 modules across, plus the border
    expect(encode(link, { ecc: "M", border: 0 }).size).toBeLessThanOrEqual(69);
  });

  test("refuses anything that isn't a whole code", async () => {
    const good = helloHash(await card());
    expect(parseHello("#share:abc:def")).toBeNull();
    expect(parseHello("#hello:")).toBeNull();
    expect(parseHello(good.replace("#hello:1.", "#hello:2."))).toBeNull();
    expect(parseHello(good.split(".").slice(0, 5).join("."))).toBeNull();
    const parts = good.split(".");
    parts[3] = "AAAA"; // not a P-256 point
    expect(parseHello(parts.join("."))).toBeNull();
    parts[3] = "bad!";
    expect(parseHello(parts.join("."))).toBeNull();
  });

  test("won't make a code without a Desk key or a share", async () => {
    const c = await card();
    expect(() => helloHash({ ...c, publicKey: "ssh-ed25519 AAAA" })).toThrow();
    expect(() => helloHash({ ...c, shareHash: "#nope" })).toThrow();
  });
});

describe("one-to-one conversations", () => {
  test("keep their flag through save and merge", () => {
    const direct = emptyChat("c1", true);
    expect(parseChat(serializeChat(direct)).direct).toBe(true);
    expect(mergeChats(emptyChat("c1"), direct).direct).toBe(true);
    expect(parseChat(serializeChat(emptyChat("c2"))).direct).toBeUndefined();
  });
});

describe("scanning a code", () => {
  test("a profile code reads back from its QR image", async () => {
    const { default: jsQR } = await import("jsqr");
    const link = helloLink(await card("Sam"), "https://desk.nexys.io/messages");
    const { data, size } = encode(link, { ecc: "M", border: 4 });
    const px = 4; // pixels per module, like a photo of a screen
    const w = size * px;
    const rgba = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++)
      for (let x = 0; x < w; x++) {
        const v = data[Math.floor(y / px)]![Math.floor(x / px)] ? 0 : 255;
        rgba.set([v, v, v, 255], (y * w + x) * 4);
      }
    const read = jsQR(rgba, w, w);
    expect(read?.data).toBe(link);
    expect(deskHashOf(read!.data)).toBe(link.slice(link.indexOf("#")));
  });

  test("only Desk codes open", () => {
    expect(deskHashOf("https://desk.nexys.io/messages#hello:1.a.b.c.d.e")).toBe(
      "#hello:1.a.b.c.d.e",
    );
    expect(deskHashOf("https://desk.nexys.io/cells#share:ab:cd")).toBe(
      "#share:ab:cd",
    );
    expect(deskHashOf("https://example.com/#top")).toBeNull();
    expect(deskHashOf("WIFI:S:home;T:WPA;P:secret;;")).toBeNull();
  });
});
