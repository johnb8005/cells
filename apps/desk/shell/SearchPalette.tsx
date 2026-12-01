import React, { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { ROUTE_BASE } from "@desk/platform/config";
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  fileNameOf,
  fileUrl,
  folderOf,
  recentFiles,
} from "@desk/platform/desktopFiles";
import { PWA_APPS, faviconFile, getPwaApp } from "@desk/platform/pwa/apps";
import { routeOf } from "@desk/platform/shellHost";
import { appOf, tabLabel, withoutHash, type Tab } from "./tabs";

// Ctrl+K: one search box for the whole of Desk. It finds open tabs, the
// apps, recently closed tabs and (desktop app) recent files.

interface Result {
  key: string;
  group: string;
  label: string;
  detail: string;
  icon: string;
  run: () => void;
}

function icon(url: string): string {
  return `${ROUTE_BASE}/${faviconFile(getPwaApp(appOf(url) ?? "desk"))}`;
}

/** Whether every word of `query` appears in `text` (case-insensitive). */
export function matches(query: string, text: string): boolean {
  const hay = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

export function SearchPalette({
  tabs,
  closed,
  onClose,
  onSelectTab,
  onOpen,
  onReopen,
}: {
  tabs: Tab[];
  closed: Tab[];
  onClose: () => void;
  onSelectTab: (id: string) => void;
  onOpen: (path: string) => void;
  onReopen: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const results = useMemo(() => {
    const done = (f: () => void) => () => {
      onClose();
      f();
    };
    const all: Result[] = [
      ...tabs.map((t) => ({
        key: `tab-${t.id}`,
        group: "Open tabs",
        label: tabLabel(t),
        detail: withoutHash(t.url),
        icon: icon(t.url),
        run: done(() => onSelectTab(t.id)),
      })),
      ...PWA_APPS.filter((a) => a.path !== "").map((a) => ({
        key: `app-${a.id}`,
        group: "Apps",
        label: a.name,
        detail: a.description,
        icon: `${ROUTE_BASE}/${faviconFile(a)}`,
        run: done(() => onOpen(a.path)),
      })),
      ...(IS_DESKTOP ? recentFiles() : []).flatMap((f) => {
        const url = fileUrl(f.path);
        if (!url) return [];
        const route = routeOf(url, ROUTE_BASE);
        return [
          {
            key: `file-${f.path}`,
            group: "Recent files",
            label: fileNameOf(f.path),
            detail: folderOf(f.path),
            icon: icon(route),
            run: done(() => onOpen(route)),
          },
        ];
      }),
      ...closed.map((t) => ({
        key: `closed-${t.id}`,
        group: "Recently closed",
        label: tabLabel(t),
        detail: withoutHash(t.url),
        icon: icon(t.url),
        run: done(() => onReopen(t.id)),
      })),
    ];
    return query.trim()
      ? all.filter((r) => matches(query, `${r.label} ${r.detail} ${r.group}`))
      : all;
  }, [query, tabs, closed, onClose, onSelectTab, onOpen, onReopen]);

  useEffect(() => setIndex(0), [query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown")
      setIndex((i) => Math.min(i + 1, results.length - 1));
    else if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
    else if (e.key === "Enter") results[index]?.run();
    else return;
    e.preventDefault();
  };

  let lastGroup = "";
  return (
    <div className="shell-palette-backdrop" onMouseDown={onClose}>
      <div
        className="shell-palette"
        role="dialog"
        aria-label="Search Desk"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <label className="shell-palette-input">
          <Search size={18} />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search apps, tabs and files"
            aria-label="Search Desk"
          />
          <button
            type="button"
            className="shell-palette-cancel"
            onClick={onClose}
          >
            Cancel
          </button>
        </label>
        <ul className="shell-palette-results" role="listbox">
          {results.length === 0 && (
            <li className="shell-palette-empty">Nothing matches “{query}”.</li>
          )}
          {results.map((r, i) => {
            const heading = r.group !== lastGroup ? r.group : null;
            lastGroup = r.group;
            return (
              <React.Fragment key={r.key}>
                {heading && (
                  <li className="shell-palette-group" role="presentation">
                    {heading}
                  </li>
                )}
                <li
                  role="option"
                  aria-selected={i === index}
                  className={i === index ? "selected" : ""}
                  onMouseEnter={() => setIndex(i)}
                  onClick={r.run}
                >
                  <img src={r.icon} alt="" />
                  <span className="shell-palette-label">{r.label}</span>
                  <span className="shell-palette-detail">{r.detail}</span>
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
