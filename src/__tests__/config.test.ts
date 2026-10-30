import { test, expect } from "bun:test";
import { detectBase } from "../config";

test("detectBase finds the static host /p/<id>/<secret> prefix", () => {
  expect(detectBase("/p/abc-123/s3cr3t/")).toBe("/p/abc-123/s3cr3t");
  expect(detectBase("/p/abc-123/s3cr3t/cells")).toBe("/p/abc-123/s3cr3t");
  expect(detectBase("/p/abc-123/s3cr3t")).toBe("/p/abc-123/s3cr3t");
});

test("detectBase keeps /desk and root deployments", () => {
  expect(detectBase("/desk/cells")).toBe("/desk");
  expect(detectBase("/desk")).toBe("/desk");
  expect(detectBase("/cells")).toBe("");
  expect(detectBase("/")).toBe("");
});
