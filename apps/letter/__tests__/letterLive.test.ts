// Live editing in Letter: block ops, merged paragraph edits, and everyone
// ending with the same document whatever order things happen in.
import { describe, expect, test } from "bun:test";
import {
  LetterLiveSync,
  diffBlocks,
  emptyState,
  mergeEdit,
  stateOf,
  visible,
  applyOp,
  type Block,
  type LetterOp,
} from "../live/letterLive";

const p = (id: string, text: string): Block => ({
  id,
  html: `<p data-b="${id}">${text}</p>`,
});

/** A server and some clients: ops queue up until `deliver`. */
function network(start: Block[], n: number) {
  const log: { op: LetterOp; from: number; id: string }[] = [];
  const queue: { op: LetterOp; from: number; id: string }[] = [];
  let next = 0;
  const clients = Array.from({ length: n }, (_, i) => {
    const sync = new LetterLiveSync(stateOf(start, {}), {
      send: (op) => {
        const id = `op${next++}`;
        queue.push({ op: structuredClone(op), from: i, id });
        return id;
      },
    });
    return sync;
  });
  return {
    clients,
    /** The server orders what was sent and everyone receives it. */
    deliver() {
      while (queue.length) {
        const m = queue.shift()!;
        log.push(m);
        clients.forEach((c, i) =>
          c.receive(m.op, { mine: i === m.from, id: m.id }),
        );
      }
    },
    log,
  };
}

const text = (blocks: Block[]) =>
  blocks.map((b) => b.html.replace(/<[^>]+>/g, "")).join(" | ");

describe("letter live: diff", () => {
  test("an edit, an insert and a removal", () => {
    const from = [p("a", "One"), p("b", "Two"), p("c", "Three")];
    const to = [p("a", "One!"), p("n", "New"), p("c", "Three")];
    const ops = diffBlocks(from, to);
    expect(ops).toEqual([
      { t: "del", id: "b" },
      { t: "put", id: "a", prev: from[0]!.html, html: to[0]!.html },
      { t: "ins", id: "n", after: "a", html: to[1]!.html },
    ]);
    const state = stateOf(from, {});
    for (const op of ops) applyOp(state, op);
    expect(visible(state)).toEqual(to);
  });

  test("a moved block goes out as one insert", () => {
    const from = [p("a", "A"), p("b", "B"), p("c", "C"), p("d", "D")];
    const to = [p("a", "A"), p("c", "C"), p("d", "D"), p("b", "B")];
    const ops = diffBlocks(from, to);
    expect(ops).toEqual([
      { t: "ins", id: "b", after: "d", html: from[1]!.html },
    ]);
  });
});

describe("letter live: merging a paragraph", () => {
  test("edits to different words both stay", () => {
    const base = "<p>The quick fox</p>";
    const theirs = "<p>The quick brown fox</p>";
    const mine = "<p>The very quick fox</p>";
    expect(mergeEdit(theirs, base, mine)).toBe(
      "<p>The very quick brown fox</p>",
    );
    const mineAfter = "<p>The quick fox jumps</p>";
    expect(mergeEdit(theirs, base, mineAfter)).toBe(
      "<p>The quick brown fox jumps</p>",
    );
  });

  test("the same words: the later edit wins", () => {
    expect(mergeEdit("<p>red</p>", "<p>blue</p>", "<p>green</p>")).toBe(
      "<p>green</p>",
    );
  });

  test("never splits a tag", () => {
    const base = "<p>a <b>bold</b> word</p>";
    const theirs = "<p>a <i>bold</i> word</p>";
    const mine = "<p>a <b>bold</b> word!</p>";
    const merged = mergeEdit(theirs, base, mine);
    expect(merged).toBe("<p>a <i>bold</i> word!</p>");
  });
});

describe("letter live: everyone ends up the same", () => {
  test("typing in different paragraphs at the same time", () => {
    const start = [p("a", "Dear Sam,"), p("b", "Thanks")];
    const net = network(start, 2);
    const [x, y] = net.clients;
    x!.localChanged([p("a", "Dear Sam and Alex,"), p("b", "Thanks")]);
    y!.localChanged([p("a", "Dear Sam,"), p("b", "Thanks a lot")]);
    net.deliver();
    expect(text(x!.blocks())).toBe("Dear Sam and Alex, | Thanks a lot");
    expect(x!.blocks()).toEqual(y!.blocks());
    expect(x!.unconfirmed()).toBe(0);
  });

  test("both add a paragraph after the same one", () => {
    const start = [p("a", "Title"), p("z", "End")];
    const net = network(start, 2);
    const [x, y] = net.clients;
    x!.localChanged([p("a", "Title"), p("x1", "From X"), p("z", "End")]);
    y!.localChanged([p("a", "Title"), p("y1", "From Y"), p("z", "End")]);
    // Before the server answers, each sees only their own
    expect(text(y!.blocks())).toBe("Title | From Y | End");
    net.deliver();
    expect(x!.blocks()).toEqual(y!.blocks());
    expect(text(x!.blocks())).toContain("From X");
    expect(text(x!.blocks())).toContain("From Y");
  });

  test("a paragraph added after one someone else removed keeps its place", () => {
    const start = [p("a", "A"), p("b", "B"), p("c", "C")];
    const net = network(start, 2);
    const [x, y] = net.clients;
    x!.localChanged([p("a", "A"), p("c", "C")]);
    y!.localChanged([p("a", "A"), p("b", "B"), p("n", "after B"), p("c", "C")]);
    net.deliver();
    expect(text(x!.blocks())).toBe("A | after B | C");
    expect(x!.blocks()).toEqual(y!.blocks());
  });

  test("an edit waiting for the server isn't undone by someone else's", () => {
    const start = [p("a", "one")];
    const net = network(start, 2);
    const [x, y] = net.clients;
    y!.localChanged([p("a", "two")]);
    net.deliver();
    x!.localChanged([p("a", "three")]);
    // y's next edit arrives while x's is still on its way
    y!.localChanged([p("a", "four")]);
    const queued = net.log.length;
    net.deliver();
    expect(net.log.length).toBe(queued + 2);
    expect(x!.blocks()).toEqual(y!.blocks());
  });

  test("random edits from three people converge", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const words = ["alpha", "beta", "gamma", "delta", "eps"];
    const start = [p("s0", "zero"), p("s1", "one"), p("s2", "two")];
    const net = network(start, 3);
    let made = 0;
    for (let round = 0; round < 60; round++) {
      for (const c of net.clients) {
        const blocks = c.blocks().map((b) => ({ ...b }));
        const kind = rnd(4);
        const i = blocks.length ? rnd(blocks.length) : 0;
        if (kind === 0 || !blocks.length) {
          const id = `n${made++}`;
          blocks.splice(i, 0, p(id, words[rnd(5)]!));
        } else if (kind === 1 && blocks.length > 1) {
          blocks.splice(i, 1);
        } else {
          const b = blocks[i]!;
          const at = b.html.indexOf("</p>");
          blocks[i] = {
            id: b.id,
            html: b.html.slice(0, at) + " " + words[rnd(5)] + b.html.slice(at),
          };
        }
        c.localChanged(blocks);
      }
      if (rnd(3) === 0) net.deliver();
    }
    net.deliver();
    const [a, b, c] = net.clients;
    expect(a!.blocks()).toEqual(b!.blocks());
    expect(b!.blocks()).toEqual(c!.blocks());
  });

  test("settings: title and page setup", () => {
    const net = network([p("a", "x")], 2);
    const [x, y] = net.clients;
    x!.localChanged(x!.blocks(), { title: '"Plan"' });
    net.deliver();
    expect(y!.meta().title).toBe('"Plan"');
  });

  test("a viewer follows but sends nothing", () => {
    const sent: LetterOp[] = [];
    const v = new LetterLiveSync(
      emptyState(),
      { send: (op) => (sent.push(op), "x") },
      () => false,
    );
    v.localChanged([p("a", "mine")]);
    expect(sent).toEqual([]);
    v.receive(
      { t: "ins", id: "b", after: null, html: p("b", "theirs").html },
      {
        mine: false,
        id: null,
      },
    );
    expect(text(v.blocks())).toBe("theirs");
  });
});

describe("letter live: the caret", () => {
  test("stays on its text when someone types before it", async () => {
    const { shiftOffset } = await import("../live/dom");
    const before = "The offsite is on Friday. Coffee";
    const after = "The offsite is on next Friday. Coffee";
    expect(shiftOffset(before, after, before.length)).toBe(after.length);
    // Typing after the caret doesn't move it
    expect(shiftOffset("ab", "abc", 1)).toBe(1);
    expect(shiftOffset("abc", "abc", 2)).toBe(2);
  });
});
