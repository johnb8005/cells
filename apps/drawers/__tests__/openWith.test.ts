import { describe, expect, test } from "bun:test";
import { sniffFormat } from "@desk/platform/storage/fileSniff";
import { openWithApp, opensInApp } from "../drawersUtils";
import { openWithUrl } from "../drawersActions";
import type { DriveFile } from "../types";

function file(name: string, type: DriveFile["type"] = "file"): DriveFile {
  return {
    id: "f1",
    name,
    type,
    parentId: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe("openWithApp", () => {
  test("spreadsheets open in Cells", () => {
    for (const name of ["a.xls", "b.XLSX", "c.csv"])
      expect(openWithApp(file(name))).toBe("cells");
  });
  test("documents open in Letter", () => {
    for (const name of ["b.DOC", "c.docx"])
      expect(openWithApp(file(name))).toBe("letter");
  });
  test("Markdown opens in Notes, straight away", () => {
    for (const name of ["a.md", "d.MARKDOWN"]) {
      expect(openWithApp(file(name))).toBe("notes");
      expect(opensInApp(file(name))).toBe(true);
    }
    for (const name of ["a.docx", "b.xlsx", "c.png", "d.txt"])
      expect(opensInApp(file(name))).toBe(false);
    expect(opensInApp(file("x.md", "folder"))).toBe(false);
  });
  test("calendars open in Calendar, straight away", () => {
    for (const name of ["a.ics", "b.ICS", "c.ical", "d.icalendar"]) {
      expect(openWithApp(file(name))).toBe("calendar");
      expect(opensInApp(file(name))).toBe(true);
    }
    expect(opensInApp(file("x.ics", "folder"))).toBe(false);
  });
  test("PDFs open in Reader, after the preview", () => {
    for (const name of ["a.pdf", "b.PDF"]) {
      expect(openWithApp(file(name))).toBe("reader");
      expect(opensInApp(file(name))).toBe(false);
    }
    expect(openWithUrl(file("a.pdf"), "reader", "zk")).toBe(
      "/reader?vaultFile=f1",
    );
    expect(openWithUrl(file("a.pdf"), "reader", "local")).toBe(
      "/reader?drawersFile=f1",
    );
  });
  test("other files and folders open in neither", () => {
    expect(openWithApp(file("a.png"))).toBeNull();
    expect(openWithApp(file("notes"))).toBeNull();
    expect(openWithApp(file("plans.docx", "folder"))).toBeNull();
  });
});

describe("openWithUrl", () => {
  test("vault files open by vault file id, so the app saves back to them", () => {
    expect(openWithUrl(file("a.xlsx"), "cells", "zk")).toBe(
      "/cells?vaultFile=f1",
    );
    expect(openWithUrl(file("a.docx"), "letter", "zk")).toBe(
      "/docs?vaultFile=f1",
    );
    expect(openWithUrl(file("a.md"), "notes", "zk")).toBe(
      "/notes?vaultFile=f1",
    );
    expect(openWithUrl(file("a.ics"), "calendar", "zk")).toBe(
      "/calendar?vaultFile=f1",
    );
  });
  test("files in this browser are imported from Drawers", () => {
    expect(openWithUrl(file("a.docx"), "letter", "local")).toBe(
      "/docs?drawersFile=f1",
    );
    expect(openWithUrl(file("a.md"), "notes", "local")).toBe(
      "/notes?drawersFile=f1",
    );
    expect(openWithUrl(file("a.ics"), "calendar", "local")).toBe(
      "/calendar?drawersFile=f1",
    );
    const cells = new URL(
      openWithUrl(file("a.csv"), "cells", "local"),
      "http://x",
    );
    expect(cells.pathname).toBe("/cells");
    expect(cells.searchParams.get("drawersFile")).toBe("f1");
    expect(cells.searchParams.get("id")).toMatch(/^wb_/);
  });
});

describe("sniffFormat", () => {
  const bytes = (s: string | number[]) =>
    typeof s === "string" ? new TextEncoder().encode(s) : new Uint8Array(s);
  test("tells real Office files from renamed ones", () => {
    expect(sniffFormat(bytes([0x50, 0x4b, 3, 4, 0, 0]))).toBe("zip");
    expect(
      sniffFormat(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0])),
    ).toBe("ole");
    expect(sniffFormat(bytes("{\\rtf1\\ansi hello}"))).toBe("rtf");
    expect(sniffFormat(bytes("﻿<html><body><table>"))).toBe("html");
    expect(sniffFormat(bytes('<?xml version="1.0"?>\n<html>'))).toBe("html");
    expect(sniffFormat(bytes("# Title\n\nSome *text*"))).toBe("text");
    expect(sniffFormat(bytes("a\tb\n1\t2\n"))).toBe("text");
    expect(sniffFormat(bytes([1, 2, 0, 4]))).toBe("binary");
  });
});
