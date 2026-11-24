// Who's in the document with you, next to the Cloud button: a green dot
// while live, and a dot for each person in their colour (the same as where
// they are in the document).
import React, { useCallback, useSyncExternalStore } from "react";
import type { LivePresence } from "../livePresence";
import "./LivePeople.css";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1
    ? parts[0]!.slice(0, 2).toUpperCase()
    : (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function LivePeople<Where>({
  presence,
}: {
  presence: LivePresence<Where>;
}) {
  const subscribe = useCallback(
    (l: () => void) => presence.subscribe(l),
    [presence],
  );
  const people = useSyncExternalStore(subscribe, () => presence.get());
  const status = useSyncExternalStore(subscribe, () => presence.status);
  if (!status) return null;
  const live = status === "live";
  const others = people.filter((p) => p.name);
  const title = !live
    ? "Reconnecting: your changes will go out when you're back"
    : others.length
      ? `Editing with ${others.map((p) => p.name).join(", ")}`
      : "Live: others who open this see your changes as you make them";
  return (
    <div className="live-people" title={title} aria-label={title} role="status">
      <span className={`live-dot ${live ? "on" : "off"}`} aria-hidden />
      {others.map((p) => (
        <span
          key={p.peer}
          className="live-avatar"
          style={{ background: p.color }}
          title={p.name}
        >
          {initials(p.name)}
        </span>
      ))}
    </div>
  );
}
