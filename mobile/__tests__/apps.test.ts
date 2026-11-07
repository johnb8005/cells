import { describe, expect, test } from "bun:test";
import { APPS, appUrl } from "../apps";

describe("appUrl", () => {
  const cells = APPS.find((app) => app.name === "Cells")!;

  test("joins the base and the route", () => {
    expect(appUrl("https://example.com/p/a/b", cells)).toBe(
      "https://example.com/p/a/b/cells",
    );
  });

  test("ignores trailing slashes on the base", () => {
    expect(appUrl("https://example.com/", cells)).toBe(
      "https://example.com/cells",
    );
  });
});
