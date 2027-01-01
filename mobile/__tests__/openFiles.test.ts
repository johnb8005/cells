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

describe("withOpenFiles", () => {
  test("offers Desk to open and to share PDFs, next to the launcher", () => {
    const m = addOpenFileFilters(manifest());
    expect(filters(m)).toEqual([
      { action: "android.intent.action.MAIN", type: undefined },
      { action: "android.intent.action.VIEW", type: "application/pdf" },
      { action: "android.intent.action.SEND", type: "application/pdf" },
    ]);
    const view = m.application[0].activity[0]["intent-filter"][1];
    expect(view.category[0].$["android:name"]).toBe(
      "android.intent.category.DEFAULT",
    );
  });

  test("adds them once, however often prebuild runs", () => {
    const m = addOpenFileFilters(addOpenFileFilters(manifest()));
    expect(filters(m)).toHaveLength(3);
  });
});

describe("openedFileRoute", () => {
  test("opens the file in Reader", () => {
    expect(
      openedFileRoute({
        id: "0123456789abcdef0123456789abcdef",
        name: "Bill & co.pdf",
      }),
    ).toBe(
      "/reader?appFile=0123456789abcdef0123456789abcdef&name=Bill+%26+co.pdf",
    );
  });
});
