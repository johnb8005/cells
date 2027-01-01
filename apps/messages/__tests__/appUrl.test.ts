import { expect, test } from "bun:test";
import { publicAppUrl } from "@desk/platform/shareLink";

// What Messages builds invite and profile links on (messagesAppUrl)
test("links made in the Android or desktop app open on the public site", () => {
  const app = { origin: "http://127.0.0.1:8123", routeBase: "", inApp: true };
  expect(publicAppUrl("messages", app)).toBe("https://desk.nexys.io/messages");
  const desktop = { origin: "tauri://localhost", routeBase: "", inApp: true };
  expect(publicAppUrl("messages", desktop)).toBe(
    "https://desk.nexys.io/messages",
  );
});
