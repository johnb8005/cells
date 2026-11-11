// The desktop app's file state for Letter
import { beforeEach, describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { documentStore, storageKeyFor } from "../documentStore";
import {
  editorShowed,
  fileToDocument,
  isBlank,
  isDirty,
  startUntitled,
} from "../desktopFile";
import { UnsupportedFileError } from "../openFromDrawers";
import { EMPTY_HEADER_FOOTER } from "../editor/headerFooter";

useDom();

describe("where the document is kept", () => {
  test("the browser keeps one document", () => {
    expect(storageKeyFor(false, new URL("http://x/docs?doc=abc"))).toBe(
      "letters-document",
    );
  });

  test("the desktop app keeps one per window", () => {
    expect(storageKeyFor(true, new URL("http://x/docs?doc=doc_1"))).toBe(
      "letters-document:doc_1",
    );
    // A window without one gets a new id, also in its address
    const url = new URL("http://x/docs?file=%2Fa.docx");
    const key = storageKeyFor(true, url);
    expect(key).toMatch(/^letters-document:doc_\w+$/);
    expect(url.searchParams.get("doc")).toBe(key.split(":")[1]);
    expect(url.searchParams.get("file")).toBe("/a.docx");
  });
});

describe("unsaved changes", () => {
  beforeEach(() => {
    documentStore.newDocument();
    startUntitled();
  });

  test("a new document is blank and clean", () => {
    expect(isDirty()).toBe(false);
    expect(isBlank()).toBe(true);
  });

  test("typing and renaming are changes; the editor tidying up is not", () => {
    documentStore.setContent("<p>Hello</p>");
    startUntitled();
    editorShowed("<p>Hello</p>\n");
    documentStore.setContent("<p>Hello</p>\n");
    expect(isDirty()).toBe(false);
    documentStore.setContent("<p>Hello there</p>");
    expect(isDirty()).toBe(true);
    documentStore.setContent("<p>Hello</p>");
    expect(isDirty()).toBe(false);
    documentStore.setTitle("Letter to Ann");
    expect(isDirty()).toBe(true);
    expect(isBlank()).toBe(false);
  });

  test("a new header or footer is a change", () => {
    documentStore.setHeaderFooter({
      ...EMPTY_HEADER_FOOTER,
      header: "Acme",
    });
    expect(isDirty()).toBe(true);
  });
});

describe("reading files", () => {
  test("Markdown and text", async () => {
    const bytes = new TextEncoder().encode("# Hi\n\nSome **bold** text");
    const { content: html } = await fileToDocument("notes.md", bytes);
    expect(html).toContain("<h1");
    expect(html).toContain("<strong>bold</strong>");
    expect(
      (await fileToDocument("a.txt", new TextEncoder().encode("plain")))
        .content,
    ).toContain("plain");
  });

  test("other files are refused with a message", async () => {
    await expect(fileToDocument("photo.png", new Uint8Array())).rejects.toThrow(
      UnsupportedFileError,
    );
  });
});
