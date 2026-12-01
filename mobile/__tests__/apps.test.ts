import { describe, expect, test } from "bun:test";
import { shellUrl } from "../apps";

describe("shellUrl", () => {
  test("joins the base and the shell route", () => {
    expect(shellUrl("https://example.com/p/a/b")).toBe(
      "https://example.com/p/a/b/apps",
    );
  });

  test("ignores trailing slashes on the base", () => {
    expect(shellUrl("https://example.com/")).toBe("https://example.com/apps");
  });
});
