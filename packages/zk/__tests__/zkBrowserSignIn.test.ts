import { describe, expect, test } from "bun:test";
import { connectAnswerUrl, parseConnectHash } from "@nexys/zk-store";
import {
  newSignInRequest,
  signInThroughBrowser,
  type BrowserHandoff,
} from "../zkBrowserSignIn";

const ORIGIN = "http://127.0.0.1:41234";

// The ZK Store web app's side, from the same SDK it runs
async function approve(url: string, userKeyRaw: Uint8Array): Promise<string> {
  const request = parseConnectHash(new URL(url).hash);
  if (!request) throw new Error("ZK Store would reject this request");
  return connectAnswerUrl(request, { userKeyRaw });
}

describe("sign in through the system browser", () => {
  test("ZK Store accepts the request and its answer opens", async () => {
    const req = await newSignInRequest("https://zk.example/", ORIGIN, "Desk");
    const parsed = parseConnectHash(new URL(req.url).hash);
    expect(parsed?.origin).toBe(ORIGIN);
    expect(parsed?.returnTo).toBe(`${ORIGIN}/connect-return`);
    expect(parsed?.appName).toBe("Desk");
    // A "Link a device" request: ZK Store gives the whole vault only to
    // Desk's own addresses, of which 127.0.0.1 is one
    const sent = JSON.parse(
      Buffer.from(new URL(req.url).hash.slice(9), "base64url").toString(),
    );
    expect(sent.device).toBe(true);
    expect(sent.access).toBeUndefined();

    const key = crypto.getRandomValues(new Uint8Array(32));
    const returned = await approve(req.url, key);
    expect(returned.startsWith(`${ORIGIN}/connect-return#zk-store:`)).toBe(
      true,
    );
    // The return page posts just the fragment
    expect(await req.finish(new URL(returned).hash)).toEqual(key);
  });

  test("a refusal or someone else's answer is an error", async () => {
    const req = await newSignInRequest("https://zk.example", ORIGIN, "Desk");
    const other = await newSignInRequest("https://zk.example", ORIGIN, "Desk");
    const theirs = await approve(other.url, new Uint8Array(32));
    await expect(req.finish(new URL(theirs).hash)).rejects.toThrow(
      "not for this request",
    );
    const refused = await connectAnswerUrl(
      parseConnectHash(new URL(req.url).hash)!,
      { error: "The user declined" },
    );
    await expect(req.finish(new URL(refused).hash)).rejects.toThrow(
      "The user declined",
    );
  });

  test("waits for the answer the shell receives", async () => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    let answer: string | null = null;
    let opened = "";
    const handoff: BrowserHandoff = {
      origin: ORIGIN,
      open: async (url) => {
        opened = url;
        // The user approves in the browser a moment later
        setTimeout(async () => {
          answer = new URL(await approve(url, key)).hash;
        }, 50);
      },
      poll: async () => answer,
    };
    const got = await signInThroughBrowser(
      handoff,
      "https://zk.example",
      "Desk",
    );
    expect(opened.startsWith("https://zk.example/#connect:")).toBe(true);
    expect(got).toEqual(key);
  });

  test("cancelling stops waiting", async () => {
    const abort = new AbortController();
    const handoff: BrowserHandoff = {
      origin: ORIGIN,
      open: async () => {
        abort.abort();
      },
      poll: async () => null,
    };
    await expect(
      signInThroughBrowser(handoff, "https://zk.example", "Desk", abort.signal),
    ).rejects.toThrow("cancelled");
  });
});
