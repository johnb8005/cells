import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  domToMarkdown,
  isMarkdownFile,
  markdownFileToNote,
  markdownToHtml,
} from "../markdown";
import { NotesStore } from "../notesStore";
import { memoryStorage } from "../../../test/zkTestbed";

useDom();

describe("opening .md files as notes", () => {
  test("a first heading is the title", () => {
    expect(
      markdownFileToNote("ignored.md", "# Trip\n\n- passport\n- **tickets**\n"),
    ).toEqual({ title: "Trip", body: "- passport\n- **tickets**" });
  });

  test("without one, the file name is", () => {
    expect(markdownFileToNote("Shopping list.md", "- milk\r\n- eggs")).toEqual({
      title: "Shopping list",
      body: "- milk\n- eggs",
    });
    expect(
      markdownFileToNote("C:\\notes\\todo.markdown", "\uFEFFDo it"),
    ).toEqual({ title: "todo", body: "Do it" });
  });

  test("knows Markdown and text files", () => {
    expect(isMarkdownFile("a.md")).toBe(true);
    expect(isMarkdownFile("A.MARKDOWN")).toBe(true);
    expect(isMarkdownFile("a.txt")).toBe(true);
    expect(isMarkdownFile("blob", "text/markdown")).toBe(true);
    expect(isMarkdownFile("a.png", "image/png")).toBe(false);
    expect(isMarkdownFile("a.docx")).toBe(false);
  });

  test("each file becomes a note", () => {
    const store = new NotesStore(memoryStorage());
    const added = store.addFiles(
      [
        { name: "one.md", text: "# One\nfirst" },
        { name: "two.md", text: "second" },
      ],
      1000,
    );
    expect(added.map((n) => [n.title, n.body])).toEqual([
      ["One", "first"],
      ["two", "second"],
    ]);
    expect(store.list()).toHaveLength(2);
    // Saved, so another load sees them
    expect(store.get(added[0]!.id)?.createdAt).toBe(1000);
  });

  test("pasted Markdown shows formatted and stays the same", () => {
    const md = [
      "## Plan",
      "",
      "Some **bold** and *italic* with `code`.",
      "",
      "- one",
      "- two",
      "",
      "1. first",
      "2. second",
      "",
      "> quoted",
      "",
      "```js",
      "const a = 1;",
      "```",
    ].join("\n");
    const div = document.createElement("div");
    div.innerHTML = markdownToHtml(md);
    expect(div.querySelector("h2")?.textContent).toBe("Plan");
    expect(div.querySelector("strong")?.textContent).toBe("bold");
    expect(div.querySelectorAll("ul li")).toHaveLength(2);
    expect(div.querySelector("pre")).not.toBeNull();
    expect(domToMarkdown(div)).toBe(md);
  });
});

describe("the file a note saves to", () => {
  test("a desktop path is remembered", async () => {
    const { baseName, fileOf, linkFile } = await import("../noteFiles");
    expect(baseName("C:\\notes\\trip.md")).toBe("trip.md");
    linkFile("n1", { path: "/home/ann/trip.md" });
    expect(fileOf("n1")).toEqual({
      name: "trip.md",
      path: "/home/ann/trip.md",
    });
    expect(JSON.parse(localStorage.getItem("desk-notes-files")!)).toEqual({
      n1: "/home/ann/trip.md",
    });
    expect(fileOf("other")).toBeUndefined();
  });
});
