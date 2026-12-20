import { describe, expect, test } from "bun:test";
import {
  RELEASES_URL,
  detectPlatform,
  downloadsFor,
} from "../router/downloads";

const ua = {
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  linux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  chromeos:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
};

describe("detectPlatform", () => {
  test("reads the operating system from the user agent", () => {
    expect(detectPlatform({ userAgent: ua.android })).toBe("android");
    expect(detectPlatform({ userAgent: ua.iphone })).toBe("ios");
    expect(detectPlatform({ userAgent: ua.mac })).toBe("macos");
    expect(detectPlatform({ userAgent: ua.windows })).toBe("windows");
    expect(detectPlatform({ userAgent: ua.linux })).toBe("linux");
  });

  test("an iPad posing as a Mac is still iOS", () => {
    expect(detectPlatform({ userAgent: ua.mac, maxTouchPoints: 5 })).toBe(
      "ios",
    );
  });

  test("ChromeOS and unknown systems have no native app", () => {
    expect(detectPlatform({ userAgent: ua.chromeos })).toBeNull();
    expect(detectPlatform({ userAgent: "curl/8.0" })).toBeNull();
  });

  test("uses client hints when the user agent is reduced", () => {
    expect(
      detectPlatform({
        userAgent: "Mozilla/5.0",
        userAgentData: { platform: "Linux" },
      }),
    ).toBe("linux");
  });
});

describe("downloadsFor", () => {
  test("a release build links to the files of its own release", () => {
    const byOs = Object.fromEntries(
      downloadsFor("v0.13.1").map((d) => [d.platform, d.href]),
    );
    expect(byOs.android).toBe(
      `${RELEASES_URL}/download/v0.13.1/desk-v0.13.1.apk`,
    );
    expect(byOs.linux).toBe(
      `${RELEASES_URL}/download/v0.13.1/Desk_0.13.1_amd64.deb`,
    );
    expect(byOs.macos).toBe(
      `${RELEASES_URL}/download/v0.13.1/Desk_0.13.1_universal.dmg`,
    );
    expect(byOs.windows).toBe(
      `${RELEASES_URL}/download/v0.13.1/Desk_0.13.1_x64-setup.exe`,
    );
  });

  test("platforms without a build are placeholders", () => {
    const missing = downloadsFor("v0.13.1")
      .filter((d) => d.href === null)
      .map((d) => d.platform);
    expect(missing).toEqual(["ios"]);
  });

  test("a dev build points at the latest release", () => {
    const linux = downloadsFor("dev").find((d) => d.platform === "linux");
    expect(linux?.href).toBe(`${RELEASES_URL}/latest`);
  });
});
