import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  domToMarkdown,
  markdownFileName,
  markdownToHtml,
  markdownToNote,
  markdownToPlain,
  noteToMarkdown,
  parseInline,
  runsToMarkdown,
  type Run,
} from "../markdown";
import { NotesStore, STORAGE_KEY } from "../notesStore";
import { memoryStorage } from "../../../test/zkTestbed";

useDom();

/** Markdown → what the editor shows → Markdown. */
function roundTrip(markdown: string): string {
  const div = document.createElement("div");
  div.innerHTML = markdownToHtml(markdown);
  return domToMarkdown(div);
}

const fromHtml = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return domToMarkdown(div);
};

describe("markdown formatting", () => {
  test("reads bold and italic", () => {
    expect(parseInline("a **b** *c* ***d*** _e_ __f__")).toEqual([
      { text: "a ", bold: false, italic: false },
      { text: "b", bold: true, italic: false },
      { text: " ", bold: false, italic: false },
      { text: "c", bold: false, italic: true },
      { text: " ", bold: false, italic: false },
      { text: "d", bold: true, italic: true },
      { text: " ", bold: false, italic: false },
      { text: "e", bold: false, italic: true },
      { text: " ", bold: false, italic: false },
      { text: "f", bold: true, italic: false },
    ]);
  });

  test("stray markers are just characters", () => {
    const plain = (s: string) =>
      parseInline(s)
        .map((r) => (r.bold || r.italic ? "!" : "") + r.text)
        .join("");
    expect(plain("2 * 3 * 4")).toBe("2 * 3 * 4");
    expect(plain("**not closed")).toBe("**not closed");
    expect(plain("snake_case_name")).toBe("snake_case_name");
    expect(plain("a \\*b\\*")).toBe("a *b*");
  });

  test("writes runs that read back the same", () => {
    const cases: Run[][] = [
      [
        { text: "a ", bold: true, italic: false },
        { text: "b", bold: true, italic: true },
      ],
      [
        { text: "x", bold: false, italic: true },
        { text: "y", bold: true, italic: false },
      ],
      [
        { text: "both", bold: true, italic: true },
        { text: " then plain", bold: false, italic: false },
      ],
      [
        {
          text: "2*3 = 6 and a_b and _c_ and back\\",
          bold: true,
          italic: false,
        },
      ],
    ];
    for (const runs of cases) {
      const md = runsToMarkdown(runs);
      const back = parseInline(md);
      expect(back.map((r) => r.text).join("")).toBe(
        runs.map((r) => r.text).join(""),
      );
      for (const r of back.filter((r) => r.text.trim()))
        expect(
          runs.some(
            (o) =>
              o.text.includes(r.text.trim()) &&
              o.bold === r.bold &&
              o.italic === r.italic,
          ),
        ).toBe(true);
    }
    expect(
      runsToMarkdown([{ text: " spaced ", bold: true, italic: false }]),
    ).toBe(" **spaced** ");
  });

  test("headings, bullets, numbers and paragraphs survive the editor", () => {
    const md = [
      "# Big",
      "## Heading",
      "Some **bold** and *italic* text",
      "",
      "- milk",
      "- *eggs*",
      "1. first",
      "2. second",
      "after",
    ].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  test("typed Markdown in a paragraph stays text", () => {
    const div = document.createElement("div");
    div.innerHTML = "<p>- not a bullet</p><p>1. nor this</p><p># or this</p>";
    const md = domToMarkdown(div);
    expect(md).toBe("\\- not a bullet\n1\\. nor this\n\\# or this");
    expect(markdownToPlain(md)).toBe("- not a bullet\n1. nor this\n# or this");
    expect(roundTrip(md)).toBe(md);
  });

  test("reads what browsers make while editing", () => {
    // Text typed into an empty editor, lines split with <br>, <b>/<i> tags
    expect(fromHtml("hello<br>world")).toBe("hello\nworld");
    expect(
      fromHtml("<div>one<br></div><div><b>two</b> <i>three</i></div>"),
    ).toBe("one\n**two** *three*");
    expect(
      fromHtml('<p><span style="font-weight: bold;">heavy</span></p>'),
    ).toBe("**heavy**");
    expect(fromHtml("<ul><li>a</li><li><br></li></ul><p><br></p>")).toBe(
      "- a\n- \n",
    );
    // A list inside an item is nested in it
    expect(fromHtml("<ul><li>a<ul><li>b</li></ul></li></ul>")).toBe(
      "- a\n  - b",
    );
  });

  test("old notes (plain text, '- ' lists) open as they were", () => {
    expect(roundTrip("milk\neggs")).toBe("milk\neggs");
    expect(roundTrip("- milk\n- eggs")).toBe("- milk\n- eggs");
    expect(markdownToHtml("")).toBe("<p><br></p>");
  });
});

describe("markdown files", () => {
  test("exports the title as a heading", () => {
    expect(noteToMarkdown("Shopping", "- milk\n- eggs")).toBe(
      "# Shopping\n\n- milk\n- eggs\n",
    );
    expect(noteToMarkdown("", "Just text")).toBe("Just text\n");
    expect(noteToMarkdown("Title only", "- ")).toBe("# Title only\n");
  });

  test("reads a file back into a note", () => {
    expect(markdownToNote("# Shopping\n\n- milk\n- eggs\n")).toEqual({
      title: "Shopping",
      body: "- milk\n- eggs",
    });
    expect(markdownToNote("Just text\r\n")).toEqual({
      title: "",
      body: "Just text",
    });
    expect(markdownToNote("## Not a title\ntext")).toEqual({
      title: "",
      body: "## Not a title\ntext",
    });
  });

  test("file names are safe", () => {
    expect(markdownFileName("Trip: Rome/Paris?")).toBe("Trip Rome Paris.md");
    expect(markdownFileName("  ")).toBe("Note.md");
  });
});

describe("notes store", () => {
  test("keeps notes in storage, newest created first", () => {
    const storage = memoryStorage();
    const store = new NotesStore(storage);
    const a = store.create(1000);
    store.update(a.id, { title: "First", body: "hello" }, 1500);
    const b = store.create(2000);
    store.update(b.id, { title: "Second" });

    const reopened = new NotesStore(storage);
    expect(reopened.list().map((n) => n.title)).toEqual(["Second", "First"]);
    expect(reopened.get(a.id)).toEqual({
      id: a.id,
      title: "First",
      body: "hello",
      createdAt: 1000,
      updatedAt: 1500,
    });
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toHaveLength(2);
  });

  test("an edit in the same millisecond still counts as newer", () => {
    const store = new NotesStore(memoryStorage());
    const a = store.create(1000);
    store.update(a.id, { body: "one" }, 1000);
    store.update(a.id, { body: "two" }, 1000);
    expect(store.get(a.id)!.updatedAt).toBe(1002);
  });

  test("notes saved before formatting load without their kind", () => {
    const storage = memoryStorage();
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: "n1",
          title: "List",
          body: "- milk",
          kind: "list",
          createdAt: 1,
          updatedAt: 2,
        },
      ]),
    );
    expect(new NotesStore(storage).get("n1")).toEqual({
      id: "n1",
      title: "List",
      body: "- milk",
      createdAt: 1,
      updatedAt: 2,
    });
  });

  test("drops a note left empty, keeps one with content", () => {
    const store = new NotesStore(memoryStorage());
    const empty = store.create();
    store.update(empty.id, { body: "- \n## " });
    expect(store.discardIfBlank(empty.id)).toBe(true);
    const kept = store.create();
    store.update(kept.id, { title: "Keep me" });
    expect(store.discardIfBlank(kept.id)).toBe(false);
    expect(store.list()).toHaveLength(1);
  });

  test("tells listeners who changed what", () => {
    const store = new NotesStore(memoryStorage());
    const seen: string[] = [];
    store.subscribe((source) => seen.push(source));
    const note = store.create();
    store.update(note.id, { body: note.body }); // nothing changed
    store.putFromVault({ ...note, title: "From the vault" });
    store.removeFromVault(note.id);
    expect(seen).toEqual(["user", "vault", "vault"]);
    expect(store.list()).toEqual([]);
  });

  test("survives bad stored data", () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, "{not json");
    expect(new NotesStore(storage).list()).toEqual([]);
  });
});
