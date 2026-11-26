import { describe, expect, test } from "bun:test";
import {
  addMessage,
  emptyMailbox,
  listMessages,
  markSpam,
  mergeMailboxes,
  move,
  parseMailbox,
  removeMessages,
  replyRecipients,
  serializeMailbox,
  setFlags,
  spamModel,
  thread,
  unreadCount,
  type Mailbox,
} from "../mailbox";
import { parseEml } from "../mime";
import { stats } from "../spam";
import { hamMail, PLAIN, REPLY, spamMail } from "./fixtures";

async function boxWith(...emls: [string, string][]): Promise<Mailbox> {
  let box = emptyMailbox();
  for (const [id, eml] of emls)
    box = addMessage(
      box,
      { id, fileId: `f-${id}`, mail: await parseEml(eml), folder: "inbox" },
      undefined,
      1000,
    ).box;
  return box;
}

describe("adding and listing", () => {
  test("indexes a message and lists it newest first", async () => {
    const box = await boxWith(["a", PLAIN], ["b", REPLY]);
    const inbox = listMessages(box, "inbox");
    expect(inbox.map((m) => m.id)).toEqual(["b", "a"]);
    expect(inbox[1]!.snippet).toBe(
      "Are you free for lunch on Friday? The usual place.",
    );
    expect(unreadCount(box, "inbox")).toBe(2);
  });

  test("adding the same id twice keeps the first", async () => {
    let box = await boxWith(["a", PLAIN]);
    const r = addMessage(box, {
      id: "a",
      fileId: "other",
      mail: await parseEml(REPLY),
      folder: "inbox",
    });
    expect(r.added).toBe(false);
    expect(r.box.messages.a!.fileId).toBe("f-a");
  });

  test("a reply joins its parent's conversation", async () => {
    const box = await boxWith(["a", PLAIN], ["b", REPLY]);
    expect(box.messages.b!.threadId).toBe(box.messages.a!.threadId);
    expect(thread(box, box.messages.a!.threadId).map((m) => m.id)).toEqual([
      "a",
      "b",
    ]);
  });

  test("search looks at sender, subject and body, outside Trash and Spam", async () => {
    let box = await boxWith(["a", PLAIN], ["b", REPLY]);
    expect(listMessages(box, "inbox", "count me").map((m) => m.id)).toEqual([
      "b",
    ]);
    expect(listMessages(box, "inbox", "ann friday").map((m) => m.id)).toEqual([
      "b",
      "a",
    ]);
    box = move(box, ["a"], "archive");
    expect(listMessages(box, "inbox", "usual place").map((m) => m.id)).toEqual([
      "a",
    ]);
    box = move(box, ["a"], "trash");
    expect(listMessages(box, "inbox", "usual place")).toEqual([]);
    expect(listMessages(box, "trash", "usual place").map((m) => m.id)).toEqual([
      "a",
    ]);
  });
});

describe("changes", () => {
  test("flags, moves and deleting for good", async () => {
    let box = await boxWith(["a", PLAIN]);
    box = setFlags(box, ["a"], { isRead: true, isStarred: true }, 2000);
    expect(box.messages.a).toMatchObject({
      isRead: true,
      isStarred: true,
      updatedAt: 2000,
    });
    box = move(box, ["a"], "archive");
    expect(listMessages(box, "archive")).toHaveLength(1);
    box = removeMessages(box, ["a"]);
    expect(listMessages(box, "archive")).toHaveLength(0);
    expect(box.messages.a!.deleted).toBe(true);
    expect(box.messages.a!.text).toBe("");
  });

  test("round-trips as JSON", async () => {
    const box = await boxWith(["a", PLAIN]);
    expect(parseMailbox(serializeMailbox(box))).toEqual(box);
    expect(() => parseMailbox("{}")).toThrow();
  });

  test("merging keeps each message's newest change", async () => {
    const base = await boxWith(["a", PLAIN]);
    const laptop = setFlags(base, ["a"], { isStarred: true }, 2000);
    const phone = move(
      addMessage(
        base,
        {
          id: "b",
          fileId: "f-b",
          mail: await parseEml(REPLY),
          folder: "inbox",
        },
        undefined,
        1500,
      ).box,
      ["a"],
      "archive",
      3000,
    );
    const merged = mergeMailboxes(laptop, phone);
    expect(Object.keys(merged.messages).sort()).toEqual(["a", "b"]);
    expect(merged.messages.a!.folder).toBe("archive");
  });
});

describe("spam", () => {
  test("marks train the filter, which files new mail once it has examples of both", async () => {
    let box = emptyMailbox();
    for (let i = 0; i < 5; i++) {
      box = addMessage(box, {
        id: `s${i}`,
        fileId: null,
        mail: await parseEml(spamMail(i)),
        folder: "inbox",
      }).box;
      box = addMessage(box, {
        id: `h${i}`,
        fileId: null,
        mail: await parseEml(hamMail(i)),
        folder: "inbox",
      }).box;
    }
    // Not trained yet: nothing filed, no score
    expect(box.messages.s4!.folder).toBe("inbox");
    expect(box.messages.s4!.spamScore).toBeNull();

    box = markSpam(box, ["s0", "s1", "s2", "s3", "s4"], true);
    box = markSpam(box, ["h0", "h1", "h2", "h3", "h4"], false);
    expect(listMessages(box, "spam")).toHaveLength(5);
    expect(stats(spamModel(box))).toMatchObject({
      spamTrained: 5,
      hamTrained: 5,
      active: true,
    });

    box = addMessage(box, {
      id: "s9",
      fileId: null,
      mail: await parseEml(spamMail(9)),
      folder: "inbox",
    }).box;
    box = addMessage(box, {
      id: "h9",
      fileId: null,
      mail: await parseEml(hamMail(9)),
      folder: "inbox",
    }).box;
    expect(box.messages.s9!.folder).toBe("spam");
    expect(box.messages.s9!.spamScore!).toBeGreaterThan(0.9);
    expect(box.messages.h9!.folder).toBe("inbox");
    expect(box.messages.h9!.spamScore!).toBeLessThan(0.1);

    // "Not spam" moves it back and retrains
    box = markSpam(box, ["s9"], false);
    expect(box.messages.s9!.folder).toBe("inbox");
    expect(stats(spamModel(box)).hamTrained).toBe(6);
  });
});

describe("replies", () => {
  test("reply goes to the sender; reply all adds the rest but not me", async () => {
    const box = await boxWith(["a", PLAIN]);
    const m = box.messages.a!;
    expect(
      replyRecipients(m, false, ["me@desk.test"]).to.map((a) => a.address),
    ).toEqual(["ann@example.com"]);
    const all = replyRecipients(m, true, ["me@desk.test"]);
    expect(all.to.map((a) => a.address)).toEqual(["ann@example.com"]);
    expect(all.cc.map((a) => a.address)).toEqual([
      "bo@example.com",
      "cy@example.com",
    ]);
  });
});
