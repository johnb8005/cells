// Who else is in the open workbook and where: their selection, drawn on
// the grid in their colour, and their names in the status bar.
import type { CellRange } from "../engine/types";

/** What each browser tells the others about itself (a live "signal"). */
export interface PresenceSignal {
  name: string;
  /** The tab they're on, by name. */
  sheet: string;
  range: CellRange;
  /** Answer with your own presence (sent by someone who just arrived). */
  hello?: boolean;
}

export interface Collaborator {
  peer: string;
  name: string;
  color: string;
  role: string;
  sheet: string | null;
  range: CellRange | null;
}

// Distinct from the selection blue and from each other, readable on white
// and on the dark theme
const COLORS = [
  "#e8710a",
  "#9334e6",
  "#188038",
  "#d93025",
  "#1a73e8",
  "#c2185b",
  "#00897b",
  "#795548",
];

function colorFor(peer: string): string {
  let h = 0;
  for (const c of peer) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

type Listener = () => void;

class Presence {
  private people = new Map<string, Collaborator>();
  private listeners = new Set<Listener>();
  private list: Collaborator[] = [];
  /** "live", "offline"… or null when the workbook isn't live. */
  status: string | null = null;
  scope: "share" | "vault" | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Everyone else, in the order they arrived. */
  get(): Collaborator[] {
    return this.list;
  }

  private emit() {
    this.list = [...this.people.values()];
    this.listeners.forEach((l) => l());
  }

  setStatus(
    status: string | null,
    scope: "share" | "vault" | null = this.scope,
  ) {
    this.status = status;
    this.scope = status ? scope : null;
    if (!status) this.people.clear();
    this.emit();
  }

  /** The peers in the channel right now. */
  setPeers(peers: { peer: string; role: string }[]) {
    const next = new Map<string, Collaborator>();
    for (const { peer, role } of peers) {
      const known = this.people.get(peer);
      next.set(
        peer,
        known
          ? { ...known, role }
          : {
              peer,
              role,
              name: "",
              color: colorFor(peer),
              sheet: null,
              range: null,
            },
      );
    }
    this.people = next;
    this.emit();
  }

  /** A presence signal from `peer`. */
  update(peer: string, signal: PresenceSignal) {
    const known = this.people.get(peer);
    this.people.set(peer, {
      peer,
      role: known?.role ?? "editor",
      color: known?.color ?? colorFor(peer),
      name: signal.name,
      sheet: signal.sheet,
      range: signal.range,
    });
    this.emit();
  }

  clear() {
    this.people.clear();
    this.emit();
  }
}

export const presence = new Presence();
