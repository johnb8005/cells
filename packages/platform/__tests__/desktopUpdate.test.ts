import { beforeEach, describe, expect, test } from "bun:test";
import {
  type DownloadEvent,
  type PendingUpdate,
  type Updater,
  checkForDesktopUpdate,
  dismissDesktopUpdate,
  getDesktopUpdateState,
  installDesktopUpdate,
  resetDesktopUpdateForTests,
} from "../desktopUpdate";

function fakeUpdate(
  install: (onEvent: (e: DownloadEvent) => void) => Promise<void> = async (
    on,
  ) => {
    on({ event: "Started", data: { contentLength: 100 } });
    on({ event: "Progress", data: { chunkLength: 40 } });
    on({ event: "Progress", data: { chunkLength: 60 } });
    on({ event: "Finished" });
  },
): PendingUpdate {
  return {
    version: "0.15.0",
    currentVersion: "0.14.13",
    downloadAndInstall: (on) => install(on ?? (() => {})),
  };
}

function fakeUpdater(
  update: PendingUpdate | null | Error,
  relaunch: () => Promise<void> = async () => {},
) {
  const calls = { check: 0, relaunch: 0 };
  const updater: Updater = {
    async check() {
      calls.check++;
      if (update instanceof Error) throw update;
      return update;
    },
    async relaunch() {
      calls.relaunch++;
      await relaunch();
    },
  };
  return { updater, calls };
}

beforeEach(() => resetDesktopUpdateForTests());

describe("desktop update check", () => {
  test("no update: nothing to show", async () => {
    const { updater } = fakeUpdater(null);
    await checkForDesktopUpdate(updater);
    expect(getDesktopUpdateState().phase).toBe("idle");
  });

  test("offline or no manifest: nothing to show", async () => {
    const { updater } = fakeUpdater(new Error("404"));
    const warn = console.warn;
    console.warn = () => {};
    await checkForDesktopUpdate(updater);
    console.warn = warn;
    expect(getDesktopUpdateState().phase).toBe("idle");
  });

  test("checks only once per launch", async () => {
    const { updater, calls } = fakeUpdater(null);
    await Promise.all([
      checkForDesktopUpdate(updater),
      checkForDesktopUpdate(updater),
    ]);
    await checkForDesktopUpdate(updater);
    expect(calls.check).toBe(1);
  });

  test("a new version is offered", async () => {
    const { updater } = fakeUpdater(fakeUpdate());
    await checkForDesktopUpdate(updater);
    expect(getDesktopUpdateState()).toMatchObject({
      phase: "available",
      version: "0.15.0",
      currentVersion: "0.14.13",
    });
  });

  test("Later hides the offer", async () => {
    await checkForDesktopUpdate(fakeUpdater(fakeUpdate()).updater);
    dismissDesktopUpdate();
    expect(getDesktopUpdateState().phase).toBe("idle");
  });
});

describe("installing", () => {
  test("downloads with progress, installs, then restarts", async () => {
    const seen: (number | null)[] = [];
    const { updater, calls } = fakeUpdater(
      fakeUpdate(async (on) => {
        on({ event: "Started", data: { contentLength: 100 } });
        seen.push(getDesktopUpdateState().progress);
        on({ event: "Progress", data: { chunkLength: 40 } });
        seen.push(getDesktopUpdateState().progress);
        expect(getDesktopUpdateState().phase).toBe("downloading");
        on({ event: "Progress", data: { chunkLength: 60 } });
        on({ event: "Finished" });
        seen.push(getDesktopUpdateState().progress);
      }),
    );
    await checkForDesktopUpdate(updater);
    await installDesktopUpdate();
    expect(seen).toEqual([null, 0.4, 1]);
    expect(calls.relaunch).toBe(1);
    expect(getDesktopUpdateState().phase).toBe("restarting");
  });

  test("a failed install can be tried again", async () => {
    let attempts = 0;
    const { updater, calls } = fakeUpdater(
      fakeUpdate(async () => {
        if (++attempts === 1) throw new Error("Authentication cancelled");
      }),
    );
    await checkForDesktopUpdate(updater);
    await installDesktopUpdate();
    expect(getDesktopUpdateState()).toMatchObject({
      phase: "failed",
      error: "Authentication cancelled",
    });
    expect(calls.relaunch).toBe(0);

    await installDesktopUpdate();
    expect(attempts).toBe(2);
    expect(calls.relaunch).toBe(1);
  });

  test("installed but the restart failed: asks to reopen Desk", async () => {
    const { updater } = fakeUpdater(fakeUpdate(), async () => {
      throw new Error("no restart");
    });
    await checkForDesktopUpdate(updater);
    const warn = console.warn;
    console.warn = () => {};
    await installDesktopUpdate();
    console.warn = warn;
    expect(getDesktopUpdateState().phase).toBe("installed");
  });

  test("Later can't interrupt a download", async () => {
    let finish = () => {};
    const { updater } = fakeUpdater(
      fakeUpdate(() => new Promise<void>((r) => (finish = r))),
    );
    await checkForDesktopUpdate(updater);
    const installing = installDesktopUpdate();
    dismissDesktopUpdate();
    expect(getDesktopUpdateState().phase).toBe("downloading");
    finish();
    await installing;
  });
});
