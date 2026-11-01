import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import { useDom } from "../../../test/dom";
import { htmlToDocx } from "../editor/docx";
import {
  fileToDocument,
  titleFromName,
  UnsupportedFileError,
} from "../openFromDrawers";

useDom();

describe("opening files in Letter", () => {
  test("Markdown becomes a formatted document", async () => {
    const { content, format } = await fileToDocument(
      new File(["# Plan\n\nSome **bold** text"], "plan.md"),
    );
    expect(format).toBe("text");
    expect(content).toContain("<h1>Plan</h1>");
    expect(content).toContain("<strong>bold</strong>");
  });

  test("a .docx, also one named .doc, opens through the Word importer", async () => {
    const buffer = await Packer.toBuffer(
      await htmlToDocx("<p>Hello <strong>Word</strong></p>", "T"),
    );
    for (const name of ["a.docx", "renamed.doc"]) {
      const { content, format } = await fileToDocument(
        new File([new Uint8Array(buffer)], name),
      );
      expect(format).toBe("zip");
      expect(content).toContain("<strong>Word</strong>");
    }
  });

  test("a Word web page saved as .doc opens as HTML", async () => {
    const { content } = await fileToDocument(
      new File(
        [
          "<html><body><p>From <em>Word</em></p><script>x()</script></body></html>",
        ],
        "page.doc",
      ),
    );
    expect(content).toContain("<em>Word</em>");
    expect(content).not.toContain("script");
  });

  test("an old binary Word file explains what to do", async () => {
    const ole = new Uint8Array([
      0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0,
    ]);
    const err = await fileToDocument(new File([ole], "old.doc")).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(UnsupportedFileError);
    expect(err.message).toContain("Save it as .docx");
  });

  test("titles drop the extension", () => {
    expect(titleFromName("Q3 plan.docx")).toBe("Q3 plan");
    expect(titleFromName("notes.md")).toBe("notes");
    expect(titleFromName(".md")).toBe("Untitled Document");
  });
});
