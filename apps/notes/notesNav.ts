// Moving between the notes list (/notes) and a note (/notes/<id>).
//
// Notes runs in a Desk tab, an iframe, and an iframe's history is not its
// own: every tab's frame and the shell around them share one list of
// entries. history.back() steps back whatever entry came last, so the back
// button only uses it when the entry before is this frame's list:
//
// - the note was opened from the list here (pushed, and marked so), and
// - no entry has been added since, by this tab or another one.
//
// Otherwise (a note opened from Drawers or from a file, a reload, another
// tab moving in between) it goes to the list by replacing the address.
// history.back() there undid another tab's step instead, or left Desk.
import { ROUTE_BASE } from "@desk/platform/config";

/** Marks an entry pushed over this frame's notes list. */
type OverList = { notesOverList: true; length: number };

/** The frame Notes runs in: the window, or a stand-in in tests. */
export type NotesFrame = {
  history: Pick<
    History,
    "length" | "state" | "back" | "pushState" | "replaceState"
  >;
  location: { pathname: string };
  dispatchEvent(event: Event): boolean;
};

const here = (): NotesFrame => window;

/** The note open in the editor, from the address: /notes/<id>. */
export function noteIdFromPath(pathname = window.location.pathname) {
  const path = pathname.slice(ROUTE_BASE.length);
  const match = path.match(/^\/notes\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]!) : null;
}

export function notesUrl(id: string | null): string {
  return `${ROUTE_BASE}/notes${id ? `/${encodeURIComponent(id)}` : ""}`;
}

/** To a note, or to the list with null. */
export function go(id: string | null, replace = false, frame = here()) {
  const { history } = frame;
  const url = notesUrl(id);
  if (replace) history.replaceState({}, "", url);
  else {
    const fromList =
      id !== null && noteIdFromPath(frame.location.pathname) === null;
    history.pushState({}, "", url);
    // The length once pushed: anything added later makes it grow
    if (fromList) {
      const state: OverList = { notesOverList: true, length: history.length };
      history.replaceState(state, "", url);
    }
  }
  frame.dispatchEvent(new Event("popstate"));
}

/** Whether history.back() lands on this frame's notes list. */
export function backIsList(frame = here()): boolean {
  const { history } = frame;
  const state = history.state as Partial<OverList> | null;
  return state?.notesOverList === true && state.length === history.length;
}

/** The back button in a note: always to the list. */
export function backToList(frame = here()) {
  if (backIsList(frame)) frame.history.back();
  else go(null, true, frame);
}
