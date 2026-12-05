import { describe, expect, test } from "bun:test";
import { backToList, go, notesUrl, type NotesFrame } from "../notesNav";

// A browser tab's history as Desk sees it: the shell and every tab's frame
// share one list of entries, and back() steps back the last one, whichever
// frame it belongs to.
class Joint {
  entries: { frame: Frame; url: string; state: unknown }[] = [];
  index = -1;
  add(frame: Frame, url: string, state: unknown) {
    this.entries.splice(this.index + 1);
    this.entries.push({ frame, url, state });
    this.index++;
  }
  back() {
    if (this.index <= 0) return;
    const undone = this.entries[this.index]!.frame;
    this.index--;
    undone.location.pathname = undone.current().url;
  }
}

type Frame = NotesFrame & { current(): Joint["entries"][number] };

/** A tab's frame, on `url`, in the shared history. */
function frame(joint: Joint, url: string): Frame {
  const f: Frame = {
    location: { pathname: url },
    current() {
      for (let i = joint.index; i >= 0; i--)
        if (joint.entries[i]!.frame === f) return joint.entries[i]!;
      throw new Error("no entry for this frame");
    },
    history: {
      get length() {
        return joint.entries.length;
      },
      get state() {
        return f.current().state;
      },
      back: () => joint.back(),
      pushState(state, _, url) {
        joint.add(f, String(url), state);
        f.location.pathname = String(url);
      },
      replaceState(state, _, url) {
        Object.assign(f.current(), { url: String(url), state });
        f.location.pathname = String(url);
      },
    },
    dispatchEvent: () => true,
  };
  joint.add(f, url, null);
  return f;
}

const LIST = notesUrl(null);

describe("the back button in a note", () => {
  test("a note opened from the list goes back to it", () => {
    const joint = new Joint();
    const notes = frame(joint, LIST);
    go("a", false, notes);
    expect(notes.location.pathname).toBe(notesUrl("a"));
    backToList(notes);
    expect(notes.location.pathname).toBe(LIST);
    // Stepped back, so the browser's back doesn't meet the note again
    expect(joint.index).toBe(0);
  });

  test("another tab opening a note in between doesn't take the step", () => {
    const joint = new Joint();
    const tabA = frame(joint, LIST);
    const tabB = frame(joint, LIST);
    go("a", false, tabA);
    go("b", false, tabB);
    backToList(tabA);
    expect(tabA.location.pathname).toBe(LIST);
    // Tab B stays on its note (it used to be the one that went back)
    expect(tabB.location.pathname).toBe(notesUrl("b"));
  });

  test("a note opened from Drawers (address replaced) goes to the list", () => {
    const joint = new Joint();
    frame(joint, "/drawers");
    const notes = frame(joint, `${LIST}?drawersFile=x`);
    go("a", true, notes);
    backToList(notes);
    expect(notes.location.pathname).toBe(LIST);
  });

  test("a note the tab started on (restored, or a file) goes to the list", () => {
    const joint = new Joint();
    frame(joint, LIST);
    const notes = frame(joint, notesUrl("a"));
    backToList(notes);
    expect(notes.location.pathname).toBe(LIST);
  });

  test("a note opened from another note goes to the list, not that note", () => {
    const joint = new Joint();
    const notes = frame(joint, notesUrl("a"));
    go("b", false, notes);
    backToList(notes);
    expect(notes.location.pathname).toBe(LIST);
  });
});
