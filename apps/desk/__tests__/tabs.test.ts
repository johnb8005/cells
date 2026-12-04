import { describe, expect, test } from "bun:test";
import {
  LAUNCHER_ROUTE,
  activateIndex,
  activeTab,
  appOf,
  closeTab,
  cycle,
  emptyState,
  frameStart,
  isLauncher,
  moveTab,
  navigateTab,
  openFromAddress,
  openTab,
  parseSaved,
  pruneFrameStarts,
  reopenClosed,
  serialize,
  tabBadge,
  tabIsDirty,
  tabLabel,
  updateTab,
  type TabsState,
} from "../shell/tabs";

function withTabs(...urls: string[]): TabsState {
  let s = emptyState();
  s = navigateTab(s, s.tabs[0]!.id, urls[0]!);
  for (const url of urls.slice(1)) s = openTab(s, url);
  return s;
}

const urls = (s: TabsState) => s.tabs.map((t) => t.url);

describe("routes", () => {
  test("apps and the launcher", () => {
    expect(appOf("/cells?id=1")).toBe("cells");
    expect(appOf("/docs#share:x")).toBe("letters");
    expect(appOf("/mail")).toBe("mail");
    expect(appOf(LAUNCHER_ROUTE)).toBeNull();
    expect(isLauncher("/")).toBe(true);
    expect(isLauncher("/apps")).toBe(true);
    expect(isLauncher("/cells")).toBe(false);
  });

  test("labels come from the page title", () => {
    const tab = { id: "a", url: "/cells?id=1", title: "" };
    expect(tabLabel(tab)).toBe("Cells");
    expect(tabLabel({ ...tab, title: "Budget 2027 · Cells" })).toBe(
      "Budget 2027",
    );
    expect(tabLabel({ ...tab, title: "Cells · Desk" })).toBe("Cells");
    expect(tabLabel({ id: "b", url: "/docs", title: "Letter - Letters" })).toBe(
      "Letter",
    );
    expect(tabLabel({ id: "c", url: "/apps", title: "x" })).toBe("New tab");
  });

  test("unsaved marks and unread counts", () => {
    expect(
      tabIsDirty({ id: "a", url: "/cells", title: "* a.xlsx - Cells" }),
    ).toBe(true);
    expect(
      tabIsDirty({ id: "a", url: "/cells", title: "a.xlsx - Cells" }),
    ).toBe(false);
    expect(tabBadge({ id: "a", url: "/messages", title: "(3) Messages" })).toBe(
      3,
    );
    expect(tabBadge({ id: "a", url: "/messages", title: "Messages" })).toBe(0);
  });
});

describe("opening and closing", () => {
  test("a new tab opens next to the active one and becomes active", () => {
    let s = withTabs("/cells", "/mail");
    s = { ...s, active: s.tabs[0]!.id };
    s = openTab(s, "/notes");
    expect(urls(s)).toEqual(["/cells", "/notes", "/mail"]);
    expect(activeTab(s).url).toBe("/notes");
  });

  test("background tabs don't take focus", () => {
    const s = openTab(withTabs("/cells"), "/mail", { background: true });
    expect(activeTab(s).url).toBe("/cells");
  });

  test("focusApp switches to the app's open tab", () => {
    let s = withTabs("/cells?id=1", "/mail");
    s = openTab(s, "/cells", { focusApp: true });
    expect(s.tabs).toHaveLength(2);
    expect(activeTab(s).url).toBe("/cells?id=1");
  });

  test("closing picks the tab to the right, else the left", () => {
    let s = withTabs("/cells", "/mail", "/notes");
    s = { ...s, active: s.tabs[1]!.id };
    s = closeTab(s, s.tabs[1]!.id);
    expect(activeTab(s).url).toBe("/notes");
    s = closeTab(s, activeTab(s).id);
    expect(activeTab(s).url).toBe("/cells");
  });

  test("closing the last tab leaves a new tab page", () => {
    let s = withTabs("/cells");
    s = closeTab(s, s.tabs[0]!.id);
    expect(urls(s)).toEqual([LAUNCHER_ROUTE]);
    expect(s.closed.map((t) => t.url)).toEqual(["/cells"]);
  });

  test("closed tabs can be reopened, newest first", () => {
    let s = withTabs("/cells", "/mail", "/notes");
    s = closeTab(s, s.tabs[2]!.id);
    s = closeTab(s, s.tabs[1]!.id);
    s = reopenClosed(s);
    expect(activeTab(s).url).toBe("/mail");
    s = reopenClosed(s);
    expect(urls(s)).toEqual(["/cells", "/mail", "/notes"]);
    expect(s.closed).toEqual([]);
  });

  test("new tab pages aren't remembered as closed", () => {
    let s = openTab(withTabs("/cells"), LAUNCHER_ROUTE);
    s = closeTab(s, activeTab(s).id);
    expect(s.closed).toEqual([]);
  });
});

describe("the address bar", () => {
  test("a deep link opens in a new tab", () => {
    const s = openFromAddress(withTabs("/cells?id=1"), "/mail");
    expect(urls(s)).toEqual(["/cells?id=1", "/mail"]);
    expect(activeTab(s).url).toBe("/mail");
  });

  test("an address already open switches to its tab, hash and all", () => {
    let s = withTabs("/cells?id=1", "/mail");
    s = openFromAddress(s, "/cells?id=1#share:abc");
    expect(s.tabs).toHaveLength(2);
    expect(activeTab(s).url).toBe("/cells?id=1#share:abc");
  });

  test("a new tab page left open becomes the deep link's tab", () => {
    const s = openFromAddress(emptyState(), "/calendar");
    expect(urls(s)).toEqual(["/calendar"]);
  });

  test("the launcher address keeps the saved tabs", () => {
    const saved = withTabs("/cells", "/mail");
    expect(openFromAddress(saved, "/apps")).toEqual(saved);
    expect(openFromAddress(saved, "/")).toEqual(saved);
  });
});

describe("moving around", () => {
  test("cycle wraps around", () => {
    let s = withTabs("/cells", "/mail", "/notes");
    s = cycle(s, 1);
    expect(activeTab(s).url).toBe("/cells");
    s = cycle(s, -1);
    expect(activeTab(s).url).toBe("/notes");
  });

  test("Ctrl+digit picks a tab, 9 the last", () => {
    const s = withTabs("/cells", "/mail", "/notes");
    expect(activeTab(activateIndex(s, 1)).url).toBe("/cells");
    expect(activeTab(activateIndex(s, 9)).url).toBe("/notes");
    expect(activateIndex(s, 5)).toBe(s);
  });

  test("tabs can be dragged to a new place", () => {
    const s = withTabs("/cells", "/mail", "/notes");
    expect(urls(moveTab(s, s.tabs[2]!.id, 0))).toEqual([
      "/notes",
      "/cells",
      "/mail",
    ]);
  });

  test("updates from the page only change state when something changed", () => {
    const s = withTabs("/cells");
    const id = s.tabs[0]!.id;
    expect(updateTab(s, id, { url: "/cells" })).toBe(s);
    const next = updateTab(s, id, { url: "/cells?id=2", title: "B · Cells" });
    expect(next.tabs[0]).toMatchObject({
      url: "/cells?id=2",
      title: "B · Cells",
    });
  });
});

describe("saving", () => {
  test("round trip, without share links in the hash", () => {
    const s = withTabs("/cells?id=1", "/messages#share:secret");
    const back = parseSaved(serialize(s));
    expect(urls(back)).toEqual(["/cells?id=1", "/messages"]);
    expect(back.active).toBe(s.active);
  });

  test("bad or missing data gives a new tab page", () => {
    for (const raw of [null, "", "{", "[]", '{"tabs":[{"id":1}]}'])
      expect(urls(parseSaved(raw))).toEqual([LAUNCHER_ROUTE]);
  });

  test("routes the shell can't show are dropped", () => {
    const back = parseSaved(
      JSON.stringify({
        tabs: [
          { id: "a", url: "/cells", title: "" },
          { id: "b", url: "https://evil.example/", title: "" },
          { id: "c", url: "/terms", title: "" },
        ],
        active: "b",
        closed: [],
      }),
    );
    expect(urls(back)).toEqual(["/cells"]);
    expect(back.active).toBe("a");
  });
});

describe("only Desk pages load in a tab", () => {
  test("other sites become a new tab page", () => {
    for (const url of [
      "//evil.example/cells",
      "/\\evil.example",
      "https://x/cells",
    ]) {
      expect(urls(openTab(emptyState(), url))).toContain(LAUNCHER_ROUTE);
      expect(urls(openFromAddress(withTabs("/mail"), url))).toEqual(["/mail"]);
      expect(urls(navigateTab(emptyState(), "x", url))).toEqual([
        LAUNCHER_ROUTE,
      ]);
    }
  });
});

describe("a tab's frame stays on the page it loaded", () => {
  // Notes moves to /notes/<id> when a note (or an opened file) opens. The
  // shell follows the address, but the frame must not be sent there again:
  // that reloaded the page, and in the desktop app it came up blank.
  test("the app moving doesn't change where the frame started", () => {
    const starts = new Map<string, string>();
    let s = withTabs("/notes");
    const id = s.active;
    expect(frameStart(starts, activeTab(s))).toBe("/notes");
    s = updateTab(s, id, { url: "/notes/abc" });
    expect(activeTab(s).url).toBe("/notes/abc");
    pruneFrameStarts(starts, s.tabs);
    expect(frameStart(starts, activeTab(s))).toBe("/notes");
  });

  test("a tab sent back to the launcher starts over with its next app", () => {
    const starts = new Map<string, string>();
    let s = withTabs("/notes");
    const id = s.active;
    frameStart(starts, activeTab(s));
    s = navigateTab(s, id, LAUNCHER_ROUTE);
    pruneFrameStarts(starts, s.tabs);
    s = navigateTab(s, id, "/cells?id=1");
    expect(frameStart(starts, activeTab(s))).toBe("/cells?id=1");
  });

  test("closed tabs are forgotten", () => {
    const starts = new Map<string, string>();
    let s = withTabs("/notes", "/mail");
    for (const tab of s.tabs) frameStart(starts, tab);
    s = closeTab(s, s.tabs[0]!.id);
    pruneFrameStarts(starts, s.tabs);
    expect([...starts.values()]).toEqual(["/mail"]);
  });
});
