import { describe, expect, test } from "bun:test";
import { conversationPath, notificationText } from "../notifications";

const m = {
  fileId: "shared:abc:def",
  conversation: "Weekend",
  id: "1",
  at: 1,
  name: "Alex",
  text: "See you at 10?",
};

describe("notification text", () => {
  test("who, where and what", () => {
    expect(notificationText(m, 1, true)).toEqual({
      title: "Alex · Weekend",
      body: "See you at 10?",
    });
  });

  test("counts what's waiting in that conversation", () => {
    expect(notificationText(m, 3, true).title).toBe(
      "Alex · Weekend (3 messages)",
    );
  });

  test("a one-to-one conversation is just the person", () => {
    expect(
      notificationText({ ...m, conversation: "Alex" }, 1, true).title,
    ).toBe("Alex");
  });

  test("without previews, nothing about the message", () => {
    expect(notificationText(m, 1, false)).toEqual({
      title: "Messages",
      body: "New message",
    });
    expect(notificationText(m, 2, false).body).toBe("2 new messages");
  });

  test("long messages are cut", () => {
    const body = notificationText(
      { ...m, text: "x".repeat(400) },
      1,
      true,
    ).body;
    expect(body.length).toBe(301);
  });

  test("a tap opens the conversation", () => {
    expect(conversationPath("shared:abc:def")).toBe(
      "/messages/shared%3Aabc%3Adef",
    );
  });
});
