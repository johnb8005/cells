// A profile link: what your QR code (or NFC tag) holds, so someone in front
// of you can add you to their Contacts and start chatting in one step.
//
//   https://…/messages#hello:1.<share id>.<link key>.<x>.<y>.<name>
//
// - The share is a new, empty conversation that only you and whoever opens
//   the link first are in: once they join, its link is turned off and your
//   code moves on to a new one.
// - x and y are your Desk key's public point (@desk/people/identity), so the
//   contact they save has your key and your messages show as verified.
// - The name is what you call yourself (base64url, UTF-8).
//
// Like a #share: link, everything is in the #fragment, which never reaches
// a server.
import { publicKeyValue } from "@desk/people/identity";

export const HELLO_PREFIX = "#hello:";

export interface HelloCard {
  name: string;
  /** Your Desk key, as a contact key value (see publicKeyValue). */
  publicKey: string;
  /** The conversation to join, as a #share: hash. */
  shareHash: string;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );

const SHARE = /^#share:([0-9a-f]+):([A-Za-z0-9_-]+)$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

/** The public point of a Desk key value, or null if it isn't one. */
function pointOf(publicKey: string): { x: string; y: string } | null {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(publicKey.trim());
  if (!m) return null;
  try {
    const jwk = JSON.parse(new TextDecoder().decode(fromB64url(m[1]!)));
    if (jwk?.kty !== "EC" || jwk?.crv !== "P-256") return null;
    if (!B64URL.test(jwk.x) || !B64URL.test(jwk.y)) return null;
    return { x: jwk.x, y: jwk.y };
  } catch {
    return null;
  }
}

/** The #hello: fragment for a card. Throws if the key or share isn't valid. */
export function helloHash(card: HelloCard): string {
  const share = SHARE.exec(card.shareHash);
  if (!share) throw new Error("Not a share link");
  const point = pointOf(card.publicKey);
  if (!point) throw new Error("Not a Desk key");
  const name = b64url(new TextEncoder().encode(card.name.trim()));
  return `${HELLO_PREFIX}1.${share[1]}.${share[2]}.${point.x}.${point.y}.${name}`;
}

/** The whole link: `appUrl` is the Messages page (messagesAppUrl()). */
export const helloLink = (card: HelloCard, appUrl: string) =>
  `${appUrl}${helloHash(card)}`;

/** What a #hello: fragment holds; null for anything else. */
export function parseHello(hash: string): HelloCard | null {
  if (!hash.startsWith(HELLO_PREFIX)) return null;
  const parts = hash.slice(HELLO_PREFIX.length).split(".");
  if (parts.length !== 6 || parts[0] !== "1") return null;
  const [, shareId, linkKey, x, y, name] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!/^[0-9a-f]+$/.test(shareId)) return null;
  if (![linkKey, x, y].every((s) => B64URL.test(s))) return null;
  if (name && !B64URL.test(name)) return null;
  try {
    if (fromB64url(x).length !== 32 || fromB64url(y).length !== 32) return null;
    const decoded = new TextDecoder("utf-8", { fatal: true })
      .decode(fromB64url(name))
      .trim()
      .slice(0, 100);
    return {
      name: decoded,
      publicKey: publicKeyValue({ kty: "EC", crv: "P-256", x, y }),
      shareHash: `#share:${shareId}:${linkKey}`,
    };
  } catch {
    return null;
  }
}
