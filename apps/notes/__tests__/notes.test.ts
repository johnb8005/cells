import { describe, expect, test } from "bun:test";
import {
  continueList,
  listToText,
  markdownFileName,
  noteToMarkdown,
  textToList,
} from "../markdown";
import { NotesStore, STORAGE_KEY } from "../notesStore";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

describe("markdown", () => {
  test("plain text becomes a bullet list and back", () => {
    expect(textToList("milk\n\neggs\n- bread")).toBe("- milk\n- eggs\n- bread");
    expect(textToList("")).toBe("- ");
    expect(listToText("- milk\n- eggs\n")).toBe("milk\neggs");
  });

  test("Enter adds an item after the caret", () => {
    const body = "- milk";
    expect(continueList(body, body.length)).toEqual({
      body: "- milk\n- ",
      caret: 9,
    });
    // splitting an item in the middle
    expect(continueList("- milkeggs", 6)).toEqual({
      body: "- milk\n- eggs",
      caret: 9,
    });
  });

  test("Enter on an empty item adds nothing", () => {
    expect(continueList("- milk\n- ", 9)).toEqual({
      body: "- milk\n- ",
      caret: 9,
    });
  });

  test("exports the title as a heading", () => {
    expect(noteToMarkdown("Shopping", "- milk\n- eggs")).toBe(
      "# Shopping\n\n- milk\n- eggs\n",
    );
    expect(noteToMarkdown("", "Just text")).toBe("Just text\n");
    expect(noteToMarkdown("Title only", "- ")).toBe("# Title only\n");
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
    const a = store.create("text", 1000);
    store.update(a.id, { title: "First", body: "hello" }, 1500);
    const b = store.create("list", 2000);
    store.update(b.id, { title: "Second" });

    const reopened = new NotesStore(storage);
    expect(reopened.list().map((n) => n.title)).toEqual(["Second", "First"]);
    expect(reopened.get(a.id)).toMatchObject({
      body: "hello",
      kind: "text",
      createdAt: 1000,
      updatedAt: 1500,
    });
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toHaveLength(2);
  });

  test("switches a note between text and bullets", () => {
    const store = new NotesStore(memoryStorage());
    const note = store.create();
    store.update(note.id, { body: "milk\neggs" });
    store.setKind(note.id, "list");
    expect(store.get(note.id)).toMatchObject({
      kind: "list",
      body: "- milk\n- eggs",
    });
    store.setKind(note.id, "text");
    expect(store.get(note.id)!.body).toBe("milk\neggs");
  });

  test("drops a note left empty, keeps one with content", () => {
    const store = new NotesStore(memoryStorage());
    const empty = store.create("list");
    expect(store.discardIfBlank(empty.id)).toBe(true);
    const kept = store.create();
    store.update(kept.id, { title: "Keep me" });
    expect(store.discardIfBlank(kept.id)).toBe(false);
    expect(store.list()).toHaveLength(1);
  });

  test("notifies listeners and deletes", () => {
    const store = new NotesStore(memoryStorage());
    let calls = 0;
    store.subscribe(() => calls++);
    const note = store.create();
    store.delete(note.id);
    expect(calls).toBe(2);
    expect(store.list()).toEqual([]);
  });

  test("survives bad stored data", () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, "{not json");
    expect(new NotesStore(storage).list()).toEqual([]);
  });
});
