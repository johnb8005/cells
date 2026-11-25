// Who else has the open document and where they are, for live editing (see
// zkLive.ts). Each app says what "where" is: Cells sends a tab and a
// selection, Letter a paragraph and a caret. Everyone gets a colour of
// their own, the same on every screen (it follows their peer id).

export interface Collaborator<Where> {
  peer: string;
  name: string;
  color: string;
  role: string;
  /** Where they are, once they've said. */
  where: Where | null;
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

export function colorFor(peer: string): string {
  let h = 0;
  for (const c of peer) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

type Listener = () => void;

export class LivePresence<Where> {
  private people = new Map<string, Collaborator<Where>>();
  private listeners = new Set<Listener>();
  private list: Collaborator<Where>[] = [];
  /** "live", "offline"… or null when the document isn't live. */
  status: string | null = null;
  scope: "share" | "vault" | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Everyone else, in the order they arrived. */
  get(): Collaborator<Where>[] {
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
    const next = new Map<string, Collaborator<Where>>();
    for (const { peer, role } of peers) {
      const known = this.people.get(peer);
      next.set(
        peer,
        known
          ? { ...known, role }
          : { peer, role, name: "", color: colorFor(peer), where: null },
      );
    }
    this.people = next;
    this.emit();
  }

  /** `peer` said who they are and where. */
  update(peer: string, name: string, where: Where | null) {
    const known = this.people.get(peer);
    this.people.set(peer, {
      peer,
      role: known?.role ?? "editor",
      color: known?.color ?? colorFor(peer),
      name,
      where,
    });
    this.emit();
  }

  clear() {
    this.people.clear();
    this.emit();
  }
}
