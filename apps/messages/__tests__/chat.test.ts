import { describe, expect, test } from "bun:test";
import {
  applyOp,
  chatFileName,
  chatTitle,
  emptyChat,
  mergeChats,
  newMessage,
  parseChat,
  participants,
  receiptsFor,
  seenBy,
  serializeChat,
  signedText,
  unreadCount,
  type Chat,
} from "../chat";
import {
  identityFromJwk,
  newIdentityKeys,
  verifySignature,
} from "@desk/people/identity";

const msg = (by: string, name: string, text: string, at: number) => ({
  ...newMessage(by, name, text, at),
  id: `${by}-${at}`,
});

function chatOf(...messages: ReturnType<typeof msg>[]): Chat {
  return messages.reduce(
    (c, message) => applyOp(c, { t: "msg", message }),
    emptyChat(),
  );
}

describe("parse and serialize", () => {
  test("round-trips", () => {
    const chat = chatOf(
      msg("owner", "Sam", "hi", 1),
      msg("m1", "Alex", "yo", 2),
    );
    chat.read.m1 = { name: "Alex", at: 2 };
    expect(parseChat(serializeChat(chat))).toEqual(chat);
  });

  test("an empty file is an empty conversation", () => {
    expect(parseChat("")).toEqual(emptyChat());
  });

  test("drops malformed messages and sorts by time", () => {
    const chat = parseChat(
      JSON.stringify({
        v: 1,
        messages: [
          { id: "b", by: "x", name: "X", text: "second", at: 2 },
          { id: "bad", by: "x", text: 3 },
          { id: "a", by: "x", name: "X", text: "first", at: 1 },
        ],
        read: { x: { name: "X", at: 2 }, y: "nope" },
      }),
    );
    expect(chat.messages.map((m) => m.text)).toEqual(["first", "second"]);
    expect(Object.keys(chat.read)).toEqual(["x"]);
  });
});

describe("merging copies", () => {
  test("keeps every message from both, once", () => {
    const shared = msg("owner", "Sam", "hello", 1);
    const a = chatOf(shared, msg("owner", "Sam", "from Sam", 3));
    const b = chatOf(shared, msg("m1", "Alex", "from Alex", 2));
    const merged = mergeChats(a, b);
    expect(merged.messages.map((m) => m.text)).toEqual([
      "hello",
      "from Alex",
      "from Sam",
    ]);
    expect(mergeChats(b, a)).toEqual(merged);
  });

  test("read markers only move forward", () => {
    const a = emptyChat();
    a.read.m1 = { name: "Alex", at: 5 };
    const b = emptyChat();
    b.read.m1 = { name: "Alex", at: 3 };
    b.read.owner = { name: "Sam", at: 4 };
    const merged = mergeChats(b, a);
    expect(merged.read.m1!.at).toBe(5);
    expect(merged.read.owner!.at).toBe(4);
  });
});

describe("live ops", () => {
  test("a message seen twice (replayed) is added once", () => {
    const m = msg("m1", "Alex", "hi", 1);
    const once = applyOp(emptyChat(), { t: "msg", message: m });
    expect(applyOp(once, { t: "msg", message: m })).toBe(once);
  });

  test("a message arriving late goes in its place", () => {
    const chat = applyOp(
      chatOf(msg("a", "A", "one", 1), msg("a", "A", "three", 3)),
      {
        t: "msg",
        message: msg("b", "B", "two", 2),
      },
    );
    expect(chat.messages.map((m) => m.text)).toEqual(["one", "two", "three"]);
  });

  test("an older read marker changes nothing", () => {
    const chat = applyOp(emptyChat(), {
      t: "read",
      by: "m1",
      marker: { name: "Alex", at: 5 },
    });
    expect(
      applyOp(chat, { t: "read", by: "m1", marker: { name: "Alex", at: 4 } }),
    ).toBe(chat);
  });
});

describe("read state", () => {
  const chat = chatOf(
    msg("owner", "Sam", "hi", 1),
    msg("m1", "Alex", "hey", 2),
    msg("m1", "Alex", "you there?", 3),
  );

  test("counts others' messages after my marker", () => {
    expect(unreadCount(chat, "owner")).toBe(2);
    const read = applyOp(chat, {
      t: "read",
      by: "owner",
      marker: { name: "Sam", at: 2 },
    });
    expect(unreadCount(read, "owner")).toBe(1);
    expect(unreadCount(read, "m1")).toBe(1);
  });

  test("seen by: only under my own last message", () => {
    expect(seenBy(chat, "m1")).toEqual([]);
    const withRead = applyOp(chat, {
      t: "read",
      by: "owner",
      marker: { name: "Sam", at: 3 },
    });
    expect(seenBy(withRead, "m1")).toEqual(["Sam"]);
    expect(seenBy(withRead, "owner")).toEqual([]);
  });

  test("participants are everyone but me", () => {
    const c = applyOp(chat, {
      t: "read",
      by: "m2",
      marker: { name: "Kim", at: 3 },
    });
    expect(participants(c, "owner")).toEqual(["Alex", "Kim"]);
    expect(participants(c, "m1")).toEqual(["Sam", "Kim"]);
  });
});

describe("names", () => {
  test("file name and title", () => {
    expect(chatFileName("Weekend / plans?")).toBe("Weekend plans.chat");
    expect(chatFileName("  ")).toBe("Conversation.chat");
    expect(chatTitle("Weekend plans.chat")).toBe("Weekend plans");
  });
});

describe("signed messages", () => {
  test("parse keeps the conversation id, keys and signatures", () => {
    const chat = parseChat(
      JSON.stringify({
        v: 1,
        id: "c1",
        messages: [
          {
            id: "m1",
            by: "owner",
            name: "A",
            text: "hi",
            at: 1,
            key: "k",
            sig: "s",
          },
          { id: "m2", by: "owner", name: "A", text: "x", at: 2, key: 5 },
        ],
        read: {},
      }),
    );
    expect(chat.id).toBe("c1");
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0]!.key).toBe("k");
    expect(chat.messages[0]!.sig).toBe("s");
    expect(parseChat(serializeChat(chat))).toEqual(chat);
  });

  test("merging keeps the conversation id from either copy", () => {
    const a = emptyChat();
    const b = emptyChat("c1");
    expect(mergeChats(a, b).id).toBe("c1");
    expect(mergeChats(b, a).id).toBe("c1");
    expect(mergeChats(a, a).id).toBeUndefined();
  });

  test("the signed text names the conversation, message and key", () => {
    const m = { id: "m1", at: 5, text: "hi", key: "K" };
    expect(signedText("c1", m)).not.toBe(signedText("c2", m));
    expect(signedText("c1", m)).not.toBe(signedText("c1", { ...m, key: "L" }));
    expect(signedText("c1", m)).not.toBe(signedText("c1", { ...m, at: 6 }));
  });

  test("a message signed with a Desk key verifies only in its conversation", async () => {
    const id = await identityFromJwk(await newIdentityKeys());
    const m = { ...newMessage("owner", "Ada", "hello", 10), key: id.publicKey };
    const sig = await id.sign(signedText("c1", m));
    expect(await verifySignature(m.key, sig, signedText("c1", m))).toBe(true);
    expect(await verifySignature(m.key, sig, signedText("c2", m))).toBe(false);
    expect(
      await verifySignature(
        m.key,
        sig,
        signedText("c1", { ...m, text: "bye" }),
      ),
    ).toBe(false);
  });
});

describe("ticks", () => {
  const base = () => {
    const chat = chatOf(
      msg("m1", "Alex", "hello", 1),
      msg("owner", "Sam", "hi both", 5),
    );
    chat.read.m1 = { name: "Alex", at: 1 };
    chat.read.m2 = { name: "Kim", at: 1 };
    return chat;
  };
  const mine = (chat: Chat) => chat.messages.find((m) => m.by === "owner")!;

  test("sent until everyone's Desk has it", () => {
    const chat = base();
    const r = receiptsFor(chat, "owner", mine(chat));
    expect(r.status).toBe("sent");
    expect(r.others.sort()).toEqual(["m1", "m2"]);
  });

  test("delivered once everyone got it, read once everyone read it", () => {
    let chat = applyOp(base(), {
      t: "got",
      by: "m1",
      marker: { name: "Alex", at: 5 },
    });
    expect(receiptsFor(chat, "owner", mine(chat)).status).toBe("sent");
    chat = applyOp(chat, {
      t: "read",
      by: "m2",
      marker: { name: "Kim", at: 5 },
    });
    const r = receiptsFor(chat, "owner", mine(chat));
    expect(r.status).toBe("delivered");
    expect(r.read.map((x) => x.name)).toEqual(["Kim"]);
    expect(r.delivered.map((x) => x.name)).toEqual(["Alex"]);
    chat = applyOp(chat, {
      t: "read",
      by: "m1",
      marker: { name: "Alex", at: 5 },
    });
    expect(receiptsFor(chat, "owner", mine(chat)).status).toBe("read");
  });

  test("alone in the conversation: just sent", () => {
    const chat = chatOf(msg("owner", "Sam", "anyone?", 1));
    expect(receiptsFor(chat, "owner", chat.messages[0]!).status).toBe("sent");
  });

  test("delivery markers only move forward, merge and survive a save", () => {
    const a = applyOp(emptyChat(), {
      t: "got",
      by: "m1",
      marker: { name: "Alex", at: 9 },
    });
    expect(
      applyOp(a, { t: "got", by: "m1", marker: { name: "Alex", at: 3 } }),
    ).toBe(a);
    const b = applyOp(emptyChat(), {
      t: "got",
      by: "m2",
      marker: { name: "Kim", at: 4 },
    });
    const merged = mergeChats(a, b);
    expect(merged.got).toEqual({
      m1: { name: "Alex", at: 9 },
      m2: { name: "Kim", at: 4 },
    });
    expect(parseChat(serializeChat(merged)).got).toEqual(merged.got);
  });

  test("a file from an older Desk has no delivery markers", () => {
    const chat = parseChat(JSON.stringify({ v: 1, messages: [], read: {} }));
    expect(chat.got).toEqual({});
  });

  test("a malformed marker op changes nothing", () => {
    const chat = emptyChat();
    expect(applyOp(chat, { t: "got", by: "x", marker: null } as never)).toBe(
      chat,
    );
  });
});
