import { describe, expect, test } from "bun:test";
// @ts-expect-error plain JS config plugin
import { addOpenFileFilters } from "../plugins/withOpenFiles";
import { openedFileRoute } from "../apps";

const manifest = () => ({
  application: [
    {
      activity: [
        {
          $: { "android:name": ".MainActivity" },
          "intent-filter": [
            {
              action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
              category: [
                { $: { "android:name": "android.intent.category.LAUNCHER" } },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const filters = (m: any) =>
  m.application[0].activity[0]["intent-filter"].map((f: any) => ({
    action: f.action[0].$["android:name"],
    type: f.data?.[0].$["android:mimeType"],
  }));

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

describe("withOpenFiles", () => {
  test("offers Desk to open and to share PDFs, spreadsheets, Word and Markdown, next to the launcher", () => {
    const m = addOpenFileFilters(manifest());
    const all = filters(m);
    expect(all[0]).toEqual({
      action: "android.intent.action.MAIN",
      type: undefined,
    });
    for (const type of ["application/pdf", XLSX, DOCX, "text/markdown"])
      for (const action of [
        "android.intent.action.VIEW",
        "android.intent.action.SEND",
      ])
        expect(all).toContainEqual({ action, type });
    const view = m.application[0].activity[0]["intent-filter"][1];
    expect(view.category[0].$["android:name"]).toBe(
      "android.intent.category.DEFAULT",
    );
  });

  test("text/plain only in Open with, not in Share", () => {
    const all = filters(addOpenFileFilters(manifest()));
    const plain = all.filter((f: any) => f.type === "text/plain");
    expect(plain).toEqual([
      { action: "android.intent.action.VIEW", type: "text/plain" },
    ]);
  });

  test("adds them once, however often prebuild runs", () => {
    const once = filters(addOpenFileFilters(manifest()));
    const twice = filters(addOpenFileFilters(addOpenFileFilters(manifest())));
    expect(twice).toEqual(once);
  });
});

const ID = "0123456789abcdef0123456789abcdef";

describe("openedFileRoute", () => {
  test("opens a PDF in Reader", () => {
    expect(openedFileRoute({ id: ID, name: "Bill & co.pdf" })).toBe(
      `/reader?appFile=${ID}&name=Bill+%26+co.pdf`,
    );
  });

  test("opens each kind of file in its app", () => {
    const route = (name: string, type?: string) =>
      openedFileRoute({ id: ID, name, type }).split("?")[0];
    expect(route("Budget.xlsx", XLSX)).toBe("/cells");
    expect(route("Old.XLS")).toBe("/cells");
    expect(route("Export.csv", "text/csv")).toBe("/cells");
    expect(route("Contract.docx", DOCX)).toBe("/docs");
    expect(route("README.md", "text/markdown")).toBe("/notes");
    // Many file managers call Markdown text/plain: the name decides
    expect(route("README.md", "text/plain")).toBe("/notes");
    expect(route("todo.txt", "text/plain")).toBe("/docs");
    // No extension: the type decides
    expect(route("Contract", DOCX)).toBe("/docs");
    expect(route("Notes", "text/markdown; charset=utf-8")).toBe("/notes");
    expect(route("Something")).toBe("/reader");
  });
});
