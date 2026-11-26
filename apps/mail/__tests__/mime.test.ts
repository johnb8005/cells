import { describe, expect, test } from "bun:test";
import {
  buildEml,
  encodeHeader,
  messageIds,
  parseAddressList,
  parseEml,
  plainText,
  snippetOf,
} from "../mime";
import { HTML_WITH_INLINE, PLAIN, REPLY } from "./fixtures";

describe("parseEml", () => {
  test("reads headers, addresses and the plain body", async () => {
    const m = await parseEml(PLAIN);
    expect(m.from).toEqual({ name: "Ann Example", address: "ann@example.com" });
    expect(m.to.map((a) => a.address)).toEqual([
      "me@desk.test",
      "bo@example.com",
    ]);
    expect(m.cc).toEqual([{ name: null, address: "cy@example.com" }]);
    expect(m.subject).toBe("Lunch on Friday?");
    expect(m.messageId).toBe("lunch-1@example.com");
    expect(m.date).toBe(Date.UTC(2026, 10, 24, 9, 30));
    expect(m.text).toContain("lunch on Friday");
  });

  test("reads the reply chain", async () => {
    const m = await parseEml(REPLY);
    expect(m.inReplyTo).toBe("lunch-1@example.com");
    expect(m.references).toEqual(["lunch-1@example.com"]);
  });

  test("decodes encoded words, HTML, inline parts and attachments", async () => {
    const m = await parseEml(HTML_WITH_INLINE);
    expect(m.from.name).toBe("Éloise");
    expect(m.subject).toBe("Café menu");
    expect(m.text).toBeNull();
    expect(m.html).toContain("<b>menu</b>");
    const inline = m.attachments.find((a) => a.contentId === "logo@x");
    expect(inline?.inline).toBe(true);
    const pdf = m.attachments.find((a) => a.filename === "menu.pdf");
    expect(pdf?.mimeType).toBe("application/pdf");
    expect(new TextDecoder().decode(pdf!.content)).toStartWith("%PDF");
    expect(plainText(m)).toContain("Today's menu");
  });
});

describe("helpers", () => {
  test("message ids", () => {
    expect(messageIds("<a@b> <c@d>")).toEqual(["a@b", "c@d"]);
    expect(messageIds(undefined)).toEqual([]);
  });

  test("snippets skip quoted lines", () => {
    expect(snippetOf("Count me in.\n\n> Are you free?")).toBe("Count me in.");
    expect(snippetOf("x".repeat(300)).length).toBe(160);
  });

  test("address lists", () => {
    expect(
      parseAddressList('Ann <ANN@x.com>, b@y.org; "Cy, D" <cy@z.io>, nope'),
    ).toEqual([
      { name: "Ann", address: "ann@x.com" },
      { name: null, address: "b@y.org" },
      { name: "Cy, D", address: "cy@z.io" },
    ]);
  });

  test("headers are encoded only when needed", () => {
    expect(encodeHeader("Hello")).toBe("Hello");
    expect(encodeHeader("Café")).toBe("=?UTF-8?B?Q2Fmw6k=?=");
  });
});

describe("buildEml", () => {
  test("round-trips through the parser, without Bcc in the headers", async () => {
    const { eml, messageId } = buildEml(
      {
        from: { name: "Me", address: "me@desk.test" },
        to: [{ name: "Ann", address: "ann@example.com" }],
        cc: [{ name: null, address: "cy@example.com" }],
        bcc: [{ name: null, address: "secret@example.com" }],
        subject: "Re: Café on Friday",
        text: "Sounds good.\nSee you there — ☕",
        inReplyTo: "lunch-1@example.com",
        references: ["lunch-1@example.com"],
      },
      { date: new Date(Date.UTC(2026, 10, 26, 12)) },
    );
    expect(eml).not.toContain("secret@example.com");
    expect(eml).toContain("\r\n\r\n");
    const m = await parseEml(eml);
    expect(m.messageId).toBe(messageId);
    expect(messageId).toEndWith("@desk.test");
    expect(m.subject).toBe("Re: Café on Friday");
    expect(m.text?.replace(/\r\n/g, "\n").trim()).toBe(
      "Sounds good.\nSee you there — ☕",
    );
    expect(m.inReplyTo).toBe("lunch-1@example.com");
    expect(m.cc[0]!.address).toBe("cy@example.com");
    expect(m.date).toBe(Date.UTC(2026, 10, 26, 12));
  });
});
