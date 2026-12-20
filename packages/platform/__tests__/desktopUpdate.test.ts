import { beforeEach, describe, expect, test } from "bun:test";
import {
  type Health,
  type UpdateSource,
  checkForDesktopUpdate,
  debUrl,
  desktopOsFromUserAgent,
  dismissDesktopUpdate,
  downloadDesktopUpdate,
  getDesktopUpdateState,
  installerUrl,
  isNewerVersion,
  parseSemver,
  resetDesktopUpdateForTests,
} from "../desktopUpdate";

const health = (tag: string): Health => ({
  tag,
  version: tag.replace(/^v/, ""),
  sha: "61c0ed4aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  deployedAt: "2026-12-04T14:00:00.000Z",
});

function fakeSource(current: string, deployed: Health | Error) {
  const opened: string[] = [];
  let fetches = 0;
  const source: UpdateSource = {
    async currentVersion() {
      return current;
    },
    async fetchHealth() {
      fetches++;
      if (deployed instanceof Error) throw deployed;
      return deployed;
    },
    async openInBrowser(url) {
      opened.push(url);
    },
  };
  return { source, opened, fetches: () => fetches };
}

beforeEach(() => resetDesktopUpdateForTests());

describe("semver", () => {
  test("parses with or without the v", () => {
    expect(parseSemver("v0.14.20")).toEqual([0, 14, 20]);
    expect(parseSemver("1.2.3")).toEqual([1, 2, 3]);
    expect(parseSemver("dev")).toBeNull();
    expect(parseSemver("1.2")).toBeNull();
    expect(parseSemver("1.2.3-beta")).toBeNull();
  });

  test("newer compares numerically, part by part", () => {
    expect(isNewerVersion("v0.14.20", "0.14.13")).toBe(true);
    expect(isNewerVersion("v0.15.0", "0.14.99")).toBe(true);
    expect(isNewerVersion("v1.0.0", "0.99.99")).toBe(true);
    expect(isNewerVersion("v0.14.10", "0.14.9")).toBe(true);
    expect(isNewerVersion("v0.14.13", "0.14.13")).toBe(false);
    expect(isNewerVersion("v0.14.12", "0.14.13")).toBe(false);
    expect(isNewerVersion("dev", "0.14.13")).toBe(false);
  });

  test("the .deb of a release", () => {
    expect(debUrl("v0.14.20")).toBe(
      "https://github.com/johnb8005/cells/releases/download/v0.14.20/Desk_0.14.20_amd64.deb",
    );
  });

  test("the installer of a release for each system", () => {
    const base =
      "https://github.com/johnb8005/cells/releases/download/v0.14.20";
    expect(installerUrl("v0.14.20", "linux")).toBe(
      `${base}/Desk_0.14.20_amd64.deb`,
    );
    expect(installerUrl("v0.14.20", "macos")).toBe(
      `${base}/Desk_0.14.20_universal.dmg`,
    );
    expect(installerUrl("v0.14.20", "windows")).toBe(
      `${base}/Desk_0.14.20_x64-setup.exe`,
    );
  });

  test("the system comes from the webview's user agent", () => {
    expect(
      desktopOsFromUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0",
      ),
    ).toBe("windows");
    expect(
      desktopOsFromUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
      ),
    ).toBe("macos");
    expect(
      desktopOsFromUserAgent(
        "Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)",
      ),
    ).toBe("linux");
  });
});

describe("desktop update check", () => {
  test("a newer release is offered with its .deb", async () => {
    const { source } = fakeSource("0.14.13", health("v0.14.20"));
    await checkForDesktopUpdate(source);
    expect(getDesktopUpdateState()).toEqual({
      currentVersion: "0.14.13",
      available: {
        version: "0.14.20",
        tag: "v0.14.20",
        downloadUrl: debUrl("v0.14.20"),
      },
    });
  });

  test("the same or an older release: nothing to show", async () => {
    await checkForDesktopUpdate(
      fakeSource("0.14.13", health("v0.14.13")).source,
    );
    expect(getDesktopUpdateState().available).toBeNull();
    resetDesktopUpdateForTests();
    await checkForDesktopUpdate(
      fakeSource("0.14.13", health("v0.14.2")).source,
    );
    expect(getDesktopUpdateState().available).toBeNull();
  });

  test("offline: nothing to show", async () => {
    const warn = console.warn;
    console.warn = () => {};
    await checkForDesktopUpdate(
      fakeSource("0.14.13", new Error("offline")).source,
    );
    console.warn = warn;
    expect(getDesktopUpdateState().available).toBeNull();
  });

  test("checks only once per launch", async () => {
    const fake = fakeSource("0.14.13", health("v0.14.13"));
    await Promise.all([
      checkForDesktopUpdate(fake.source),
      checkForDesktopUpdate(fake.source),
    ]);
    await checkForDesktopUpdate(fake.source);
    expect(fake.fetches()).toBe(1);
  });

  test("Download opens the .deb in the browser", async () => {
    const fake = fakeSource("0.14.13", health("v0.14.20"));
    await checkForDesktopUpdate(fake.source);
    await downloadDesktopUpdate();
    expect(fake.opened).toEqual([debUrl("v0.14.20")]);
  });

  test("Mac and Windows are offered their own installer", async () => {
    for (const os of ["macos", "windows"] as const) {
      resetDesktopUpdateForTests();
      const fake = fakeSource("0.14.13", health("v0.14.20"));
      await checkForDesktopUpdate({ ...fake.source, os: () => os });
      await downloadDesktopUpdate();
      expect(fake.opened).toEqual([installerUrl("v0.14.20", os)]);
    }
  });

  test("Later hides the offer", async () => {
    await checkForDesktopUpdate(
      fakeSource("0.14.13", health("v0.14.20")).source,
    );
    dismissDesktopUpdate();
    expect(getDesktopUpdateState().available).toBeNull();
  });
});
