import { afterEach, describe, expect, test } from "bun:test";
import {
  OpenedFileGoneError,
  openedFileFromSearch,
  readOpenedFile,
} from "../openedFiles";

const ID = "0123456789abcdef0123456789abcdef";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("openedFileFromSearch", () => {
  test("reads the id and the name", () => {
    expect(openedFileFromSearch(`?appFile=${ID}&name=Budget.xlsx`)).toEqual({
      id: ID,
      name: "Budget.xlsx",
    });
    expect(openedFileFromSearch(`?appFile=${ID}`, "Note.md")).toEqual({
      id: ID,
      name: "Note.md",
    });
  });

  test("only the app server's own ids", () => {
    expect(openedFileFromSearch("")).toBeNull();
    expect(openedFileFromSearch("?appFile=../download/x")).toBeNull();
    expect(openedFileFromSearch(`?appFile=${ID.toUpperCase()}`)).toBeNull();
  });
});

describe("readOpenedFile", () => {
  test("fetches the copy from the app's server", async () => {
    let asked = "";
    globalThis.fetch = (async (url: string) => {
      asked = url;
      return new Response("# Hello");
    }) as unknown as typeof fetch;
    const file = await readOpenedFile(
      { id: ID, name: "a.md" },
      "text/markdown",
    );
    expect(asked).toBe(`/opened/${ID}`);
    expect(file.name).toBe("a.md");
    expect(file.type).toBe("text/markdown");
    expect(await file.text()).toBe("# Hello");
  });

  test("says to open it again when the app no longer has it", async () => {
    globalThis.fetch = (async () =>
      new Response("", { status: 404 })) as unknown as typeof fetch;
    const err = await readOpenedFile({ id: ID, name: "a.docx" }).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(OpenedFileGoneError);
    expect(err.message).toContain("“a.docx” isn't available any more");
  });
});
