import { beforeEach, describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  MAX_RECENT,
  addRecentFile,
  appForFile,
  appUrl,
  extensionOf,
  fileNameOf,
  bytesOf,
  fileUrl,
  folderOf,
  joinPath,
  onRecentFilesChange,
  recentFiles,
  removeRecentFile,
  safeFileName,
  stemOf,
  windowTitle,
} from "../desktopFiles";
import { fileShortcut } from "../useDesktopFile";

useDom();

describe("paths", () => {
  test("names, extensions and folders, on Linux and Windows", () => {
    expect(fileNameOf("/home/ann/Budget 2026.xlsx")).toBe("Budget 2026.xlsx");
    expect(fileNameOf("C:\\Users\\ann\\Letter.docx")).toBe("Letter.docx");
    expect(extensionOf("/home/ann/Budget.XLSX")).toBe("xlsx");
    expect(extensionOf("/home/ann/README")).toBe("");
    expect(extensionOf("/home/ann/.profile")).toBe("");
    expect(stemOf("/home/ann/my.report.md")).toBe("my.report");
    expect(folderOf("/home/ann/Budget.xlsx")).toBe("/home/ann/");
    expect(folderOf("C:\\Users\\ann\\Letter.docx")).toBe("C:\\Users\\ann\\");
    expect(folderOf("Budget.xlsx")).toBe("");
  });

  test("a name inside a folder", () => {
    expect(joinPath("/home/ann", "a.pdf")).toBe("/home/ann/a.pdf");
    expect(joinPath("/home/ann/", "a.pdf")).toBe("/home/ann/a.pdf");
    expect(joinPath("C:\\Users\\ann", "a.pdf")).toBe("C:\\Users\\ann\\a.pdf");
  });

  test("safe file names", () => {
    expect(safeFileName("Q1/Q2: plan?")).toBe("Q1-Q2- plan-");
    expect(safeFileName("  ")).toBe("Untitled");
  });

  test("each file opens in the app that reads it", () => {
    expect(appForFile("/a/b.xlsx")).toBe("cells");
    expect(appForFile("/a/b.csv")).toBe("cells");
    expect(appForFile("/a/b.docx")).toBe("letter");
    expect(appForFile("/a/b.md")).toBe("letter");
    expect(appForFile("/a/b.png")).toBeNull();
    expect(fileUrl("/home/ann/Budget.xlsx")).toBe(
      "/cells?file=%2Fhome%2Fann%2FBudget.xlsx",
    );
    expect(fileUrl("/home/ann/a.png")).toBeNull();
    // Markdown opens as a note; calendars and contacts are imported
    expect(fileUrl("/home/ann/Plan.MD")).toBe(
      "/notes?file=%2Fhome%2Fann%2FPlan.MD",
    );
    expect(fileUrl("/home/ann/Plan.txt")).toBe(
      "/docs?file=%2Fhome%2Fann%2FPlan.txt",
    );
    expect(fileUrl("/home/ann/Trip.ics")).toBe(
      "/calendar?file=%2Fhome%2Fann%2FTrip.ics",
    );
    expect(fileUrl("/home/ann/Sam.vcf")).toBe(
      "/contacts?file=%2Fhome%2Fann%2FSam.vcf",
    );
    expect(fileUrl("/home/ann/Lease.pdf")).toBe(
      "/reader?file=%2Fhome%2Fann%2FLease.pdf",
    );
    expect(appUrl("letter")).toBe("/docs");
  });

  test("the window title marks unsaved changes", () => {
    expect(windowTitle("Budget.xlsx", false, "Cells")).toBe(
      "Budget.xlsx — Cells",
    );
    expect(windowTitle("Budget.xlsx", true, "Cells")).toBe(
      "*Budget.xlsx — Cells",
    );
  });
});

describe("recent files", () => {
  beforeEach(() => localStorage.clear());

  test("newest first, without duplicates, per app", () => {
    addRecentFile("cells", "/a/one.xlsx", 1);
    addRecentFile("letter", "/a/two.docx", 2);
    addRecentFile("cells", "/a/one.xlsx", 3);
    expect(recentFiles().map((f) => f.path)).toEqual([
      "/a/one.xlsx",
      "/a/two.docx",
    ]);
    expect(recentFiles("letter").map((f) => f.path)).toEqual(["/a/two.docx"]);
    removeRecentFile("/a/one.xlsx");
    expect(recentFiles("cells")).toEqual([]);
  });

  test("keeps a bounded list and survives bad data", () => {
    for (let i = 0; i < MAX_RECENT + 5; i++)
      addRecentFile("cells", `/a/${i}.xlsx`);
    expect(recentFiles()).toHaveLength(MAX_RECENT);
    localStorage.setItem("desk-recent-files", "{not json");
    expect(recentFiles()).toEqual([]);
    localStorage.setItem(
      "desk-recent-files",
      JSON.stringify([{ path: "/x.xlsx", app: "nope" }, null]),
    );
    expect(recentFiles()).toEqual([]);
  });

  test("tells listeners about changes", () => {
    let calls = 0;
    const stop = onRecentFilesChange(() => calls++);
    addRecentFile("cells", "/a/one.xlsx");
    stop();
    addRecentFile("cells", "/a/two.xlsx");
    expect(calls).toBe(1);
  });
});

describe("file shortcuts", () => {
  const key = (k: string, shiftKey = false, altKey = false) => ({
    key: k,
    shiftKey,
    altKey,
  });

  test("Ctrl+N, O, S, Shift+S and W", () => {
    expect(fileShortcut(key("n"), true)).toBe("new");
    expect(fileShortcut(key("o"), true)).toBe("open");
    expect(fileShortcut(key("s"), true)).toBe("save");
    expect(fileShortcut(key("S", true), true)).toBe("saveAs");
    expect(fileShortcut(key("w"), true)).toBe("close");
  });

  test("other keys and plain typing are left alone", () => {
    expect(fileShortcut(key("s"), false)).toBeNull();
    expect(fileShortcut(key("b"), true)).toBeNull();
    expect(fileShortcut(key("N", true), true)).toBeNull();
    expect(fileShortcut(key("s", false, true), true)).toBeNull();
  });

  test("reads file bytes from any frame's ArrayBuffer", async () => {
    const { runInNewContext } = await import("node:vm");
    // An ArrayBuffer from another realm, like the shell page's in a tab
    const foreign = runInNewContext(
      "new Uint8Array([104, 105]).buffer",
    ) as ArrayBuffer;
    expect(foreign instanceof ArrayBuffer).toBe(false);
    expect([...bytesOf(foreign)]).toEqual([104, 105]);
    expect([...bytesOf([1, 2, 3])]).toEqual([1, 2, 3]);
    expect([...bytesOf(new Uint8Array([7, 8, 9]).subarray(1))]).toEqual([8, 9]);
  });
});
