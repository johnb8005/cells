import { test, expect, describe } from "bun:test";
import {
  ANDROID_PACKAGE,
  DOWNLOAD_URL,
  PUBLIC_ORIGIN,
  androidAppLink,
  onAndroidBrowser,
  publicAppUrl,
} from "../shareLink";

describe("publicAppUrl", () => {
  test("a browser's links stay on its site, under its base", () => {
    expect(
      publicAppUrl("drawers", {
        origin: "https://desk.nexys.io",
        routeBase: "",
        inApp: false,
      }),
    ).toBe("https://desk.nexys.io/drawers");
    expect(
      publicAppUrl("drawers", {
        origin: "https://static.nexys.io",
        routeBase: "/p/a/b",
        inApp: false,
      }),
    ).toBe("https://static.nexys.io/p/a/b/drawers");
  });

  test("the apps link to the public site", () => {
    expect(
      publicAppUrl("drawers", {
        origin: "http://127.0.0.1:8735",
        routeBase: "",
        inApp: true,
      }),
    ).toBe(`${PUBLIC_ORIGIN}/drawers`);
    expect(
      publicAppUrl("cells", {
        origin: "tauri://localhost",
        routeBase: "",
        inApp: false,
      }),
    ).toBe(`${PUBLIC_ORIGIN}/cells`);
  });
});

describe("androidAppLink", () => {
  test("opens the page in the app, or gets the app", () => {
    const link = androidAppLink(
      "https://desk.nexys.io/drawers#share:ab12:KEY_-x",
    );
    expect(link).toBe(
      "intent://open?path=%2Fdrawers%23share%3Aab12%3AKEY_-x" +
        `#Intent;scheme=desk;package=${ANDROID_PACKAGE};` +
        `S.browser_fallback_url=${encodeURIComponent(DOWNLOAD_URL)};end`,
    );
  });

  test("the app reads the path back from desk://open", () => {
    // The intent becomes desk://open?path=…; the app decodes path (mobile/App.tsx)
    const link = androidAppLink("https://desk.nexys.io/drawers#share:ab:K");
    const path = /path=([^&#]+)/.exec(link)![1]!;
    expect(decodeURIComponent(path)).toBe("/drawers#share:ab:K");
  });
});

test("onAndroidBrowser", () => {
  expect(
    onAndroidBrowser({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile",
    }),
  ).toBe(true);
  expect(
    onAndroidBrowser({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
    }),
  ).toBe(false);
});
