// Every app connects to the vault through one dialog: inside the Desk shell
// the shell shows it over the window; without a shell the page shows it.
import { afterEach, describe, expect, test } from "bun:test";
import {
  closeVault,
  openVault,
  vaultDialogApp,
  vaultLabel,
  vaultTitle,
} from "../ui/VaultConnect";
import type { DeskShellApi } from "@desk/platform/shellHost";

const g = globalThis as unknown as { window?: unknown };
const hadWindow = "window" in g;
const savedWindow = g.window;

/** A page whose parent is `parent` (a shell, or itself). */
function page(parent?: Partial<DeskShellApi>) {
  const self: Record<string, unknown> = {};
  self.parent = parent ? { __deskShell: parent } : self;
  g.window = self;
}

afterEach(() => {
  closeVault();
  if (hadWindow) g.window = savedWindow;
  else delete g.window;
});

describe("openVault", () => {
  test("in a shell tab, the shell shows the dialog for the app", () => {
    const asked: string[] = [];
    page({ openVault: (app) => void asked.push(app) });
    openVault("Mail");
    openVault("Calendar");
    expect(asked).toEqual(["Mail", "Calendar"]);
    // ...and the tab doesn't show a second one
    expect(vaultDialogApp()).toBeNull();
  });

  test("with a shell that can't, the page shows it itself", () => {
    page({ open: () => {} });
    openVault("Notes");
    expect(vaultDialogApp()).toBe("Notes");
    closeVault();
    expect(vaultDialogApp()).toBeNull();
  });

  test("without a shell, the page shows it", () => {
    page();
    openVault();
    expect(vaultDialogApp()).toBe("Desk");
  });
});

describe("labels", () => {
  test("one wording for every app's vault button", () => {
    expect(vaultLabel({ status: "locked" })).toBe("Connect vault");
    expect(vaultLabel({ status: "busy" })).toBe("Connecting…");
    expect(vaultLabel({ status: "unlocked" })).toBe("Vault");
  });

  test("the tooltip names the server once connected", () => {
    expect(
      vaultTitle({ status: "unlocked", server: "https://zk.nexys.io" }),
    ).toBe("Vault connected · zk.nexys.io");
    expect(
      vaultTitle({ status: "locked", server: "https://zk.nexys.io" }),
    ).toMatch(/^Connect your ZK Store vault/);
  });
});
