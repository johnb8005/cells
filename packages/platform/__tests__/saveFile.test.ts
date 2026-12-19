import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { saveBlob } from "../saveFile";

const registered = !GlobalRegistrator.isRegistered;
if (registered) GlobalRegistrator.register();
afterAll(() => {
  if (registered) void GlobalRegistrator.unregister();
});

type AndroidWindow = Window & {
  __DESK_ANDROID__?: boolean;
  __DESK_IOS__?: boolean;
  ReactNativeWebView?: { postMessage(m: string): void };
};
const win = window as AndroidWindow;
let realFetch = globalThis.fetch;
let clicked: { href: string; download: string }[] = [];
const realClick = HTMLAnchorElement.prototype.click;

beforeEach(() => {
  realFetch = globalThis.fetch;
  clicked = [];
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    clicked.push({ href: this.getAttribute("href")!, download: this.download });
  };
});

afterEach(() => {
  HTMLAnchorElement.prototype.click = realClick;
  globalThis.fetch = realFetch;
  delete win.__DESK_ANDROID__;
  delete win.__DESK_IOS__;
  delete win.ReactNativeWebView;
});

test("in a browser, a blob: link with the file's name", async () => {
  await saveBlob(new Blob(["x"], { type: "application/pdf" }), "a.pdf");
  expect(clicked).toHaveLength(1);
  expect(clicked[0]!.href).toStartWith("blob:");
  expect(clicked[0]!.download).toBe("a.pdf");
});

test("in the Android app, the app's server keeps the file and the link points there", async () => {
  win.__DESK_ANDROID__ = true;
  win.ReactNativeWebView = { postMessage() {} };
  const id = "0123456789abcdef0123456789abcdef";
  let sent: { url: string; init?: RequestInit } | null = null;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    sent = { url, init };
    return new Response(id);
  }) as typeof fetch;
  await saveBlob(
    new Blob(["%PDF"], { type: "application/pdf" }),
    "Q4 report é.pdf",
  );
  expect(sent!.url).toBe("/download");
  expect(sent!.init?.method).toBe("POST");
  const headers = sent!.init?.headers as Record<string, string>;
  expect(headers["X-Desk-Download"]).toBe("1");
  expect(headers["Content-Type"]).toBe("application/pdf");
  expect(clicked).toEqual([
    {
      href: `/download/${id}/${encodeURIComponent("Q4 report é.pdf")}`,
      download: "Q4 report é.pdf",
    },
  ]);
});

test("in the Android app without its server, falls back to a blob: link", async () => {
  win.__DESK_ANDROID__ = true;
  win.ReactNativeWebView = { postMessage() {} };
  globalThis.fetch = (async () =>
    new Response("", { status: 404 })) as unknown as typeof fetch;
  await saveBlob(new Blob(["x"]), "b.txt");
  expect(clicked[0]!.href).toStartWith("blob:");
});

test("in the iOS app, the app's server keeps the file and the app shares it", async () => {
  win.__DESK_ANDROID__ = true;
  win.__DESK_IOS__ = true;
  const posted: string[] = [];
  win.ReactNativeWebView = { postMessage: (m) => posted.push(m) };
  const id = "fedcba9876543210fedcba9876543210";
  globalThis.fetch = (async () => new Response(id)) as unknown as typeof fetch;
  await saveBlob(new Blob(["x"], { type: "text/csv" }), "Sheet 1.csv");
  expect(clicked).toEqual([]);
  expect(posted.map((m) => JSON.parse(m))).toEqual([
    {
      type: "share-file",
      path: `/download/${id}/${encodeURIComponent("Sheet 1.csv")}`,
    },
  ]);
});
