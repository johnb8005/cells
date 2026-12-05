import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  Plus,
  Repeat,
  Sun,
  Upload,
} from "lucide-react";
import {
  VaultButton,
  VaultConnectScreen,
  useVaultDialogOpen,
  useZkState,
} from "@desk/zk/ui/VaultConnect";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { calendarStore, type EventDraft } from "./calendarStore";
import {
  dayOfInstant,
  dayValue,
  isRecurring,
  occurrencesBetween,
  type CalendarEvent,
  type DayValue,
  type Occurrence,
} from "./events";
import { icsFileName, parseIcs, serializeIcs } from "./ics";
import {
  addDays,
  addMonths,
  clockMinutes,
  firstDayOfWeek,
  isBar,
  layoutDay,
  monthGridStart,
  placeInLanes,
  startOfMonth,
  startOfWeek,
  type Placed,
} from "./layout";
import { EventDialog, type DialogTarget } from "./EventDialog";
import { calendarSync, loadFromVault, reconnect } from "./vault";
import {
  OpenFileError,
  fileFromAddress,
  readFileToImport,
  withoutFile,
} from "./openFromDrawers";
import { DAY, localZone, zoneFor } from "./zones";
import "./CalendarApp.css";

type View = "month" | "week" | "day";
const VIEW_KEY = "desk-calendar-view";
const HOUR_PX = 48;

function savedView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === "month" || v === "week" || v === "day") return v;
  } catch {
    /* private mode */
  }
  return typeof window !== "undefined" && window.innerWidth < 640
    ? "day"
    : "month";
}

const today = (): DayValue => dayValue(new Date());

function fmt(day: DayValue, options: Intl.DateTimeFormatOptions): string {
  return new Date(day).toLocaleDateString(undefined, {
    ...options,
    timeZone: "UTC",
  });
}

function formatTime(utc: number): string {
  return new Date(utc).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function rangeLabel(view: View, anchor: DayValue, weekStart: number): string {
  if (view === "month") return fmt(anchor, { month: "long", year: "numeric" });
  if (view === "day")
    return fmt(anchor, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year:
        new Date(anchor).getUTCFullYear() === new Date().getFullYear()
          ? undefined
          : "numeric",
    });
  const first = startOfWeek(anchor, weekStart);
  const last = addDays(first, 6);
  const a = new Date(first);
  const b = new Date(last);
  if (a.getUTCMonth() === b.getUTCMonth())
    return fmt(first, { month: "long", year: "numeric" });
  if (a.getUTCFullYear() === b.getUTCFullYear())
    return `${fmt(first, { month: "short" })} – ${fmt(last, { month: "short", year: "numeric" })}`;
  return `${fmt(first, { month: "short", year: "numeric" })} – ${fmt(last, { month: "short", year: "numeric" })}`;
}

async function saveFile(name: string, text: string) {
  if (IS_DESKTOP) {
    const { pickSavePath, writeFileBytes } =
      await import("@desk/platform/desktopFiles");
    const path = await pickSavePath(
      name,
      [{ name: "iCalendar", extensions: ["ics"] }],
      "Export calendar",
    );
    if (path) await writeFileBytes(path, text);
    return;
  }
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/calendar;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="cal-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

function EventChip({
  placed,
  onOpen,
}: {
  placed: Placed;
  onOpen: (o: Occurrence) => void;
}) {
  const o = placed.occurrence;
  const bar =
    o.allDay ||
    placed.span > 1 ||
    placed.continuesAfter ||
    placed.continuesBefore;
  const title = o.event.title || "(No title)";
  return (
    <button
      className={`cal-chip${bar ? " is-bar" : ""}${placed.continuesBefore ? " from-before" : ""}${placed.continuesAfter ? " goes-on" : ""}`}
      style={{
        gridColumn: `${placed.col + 1} / span ${placed.span}`,
        gridRow: placed.lane + 2,
      }}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(o);
      }}
      title={`${title}${o.event.location ? ` · ${o.event.location}` : ""}`}
    >
      {!bar && <span className="cal-chip-dot" aria-hidden />}
      {!o.allDay && !placed.continuesBefore && (
        <span className="cal-chip-time">{formatTime(o.start)}</span>
      )}
      <span className="cal-chip-title">{title}</span>
      {isRecurring(o.event) && (
        <Repeat size={11} className="cal-chip-repeat" aria-label="Repeats" />
      )}
    </button>
  );
}

function MonthView({
  anchor,
  weekStart,
  events,
  onOpen,
  onNewOnDay,
  onShowDay,
}: {
  anchor: DayValue;
  weekStart: number;
  events: CalendarEvent[];
  onOpen: (o: Occurrence) => void;
  onNewOnDay: (day: DayValue) => void;
  onShowDay: (day: DayValue) => void;
}) {
  const gridStart = monthGridStart(anchor, weekStart);
  const month = new Date(startOfMonth(anchor)).getUTCMonth();
  const todayValue = today();
  const occurrences = useMemo(
    () => occurrencesBetween(events, gridStart, addDays(gridStart, 42)),
    [events, gridStart],
  );

  // As many lanes as fit in a week row
  const gridRef = useRef<HTMLDivElement>(null);
  const [lanes, setLanes] = useState(3);
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const row = el.querySelector(".cal-week-row") as HTMLElement | null;
      if (!row) return;
      setLanes(Math.max(1, Math.floor((row.clientHeight - 28) / 22) - 1));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="cal-month">
      <div className="cal-weekday-names" aria-hidden>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>
            {fmt(addDays(gridStart, i), { weekday: "short" })}
          </span>
        ))}
      </div>
      <div className="cal-month-grid" ref={gridRef}>
        {Array.from({ length: 6 }, (_, w) => {
          const rowStart = addDays(gridStart, w * 7);
          const placed = placeInLanes(occurrences, rowStart, 7);
          const visible = placed.filter((p) => p.lane < lanes);
          const hidden = new Array(7).fill(0);
          for (const p of placed)
            if (p.lane >= lanes)
              for (let c = p.col; c < p.col + p.span; c++) hidden[c]++;
          return (
            <div className="cal-week-row" key={w}>
              {Array.from({ length: 7 }, (_, d) => {
                const day = addDays(rowStart, d);
                const inMonth = new Date(day).getUTCMonth() === month;
                return (
                  <div
                    key={`bg${d}`}
                    className={`cal-day-cell${inMonth ? "" : " is-other-month"}${day === todayValue ? " is-today" : ""}`}
                    style={{ gridColumn: d + 1, gridRow: "1 / -1" }}
                    onClick={() => onNewOnDay(day)}
                    aria-label={fmt(day, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                    })}
                  />
                );
              })}
              {Array.from({ length: 7 }, (_, d) => {
                const day = addDays(rowStart, d);
                const inMonth = new Date(day).getUTCMonth() === month;
                return (
                  <button
                    key={`n${d}`}
                    className={`cal-day-number${day === todayValue ? " is-today" : ""}${inMonth ? "" : " is-other-month"}`}
                    style={{ gridColumn: d + 1, gridRow: 1 }}
                    onClick={() => onShowDay(day)}
                    title="Show this day"
                  >
                    {new Date(day).getUTCDate() === 1
                      ? fmt(day, { day: "numeric", month: "short" })
                      : new Date(day).getUTCDate()}
                  </button>
                );
              })}
              {visible.map((p) => (
                <EventChip key={p.occurrence.key} placed={p} onOpen={onOpen} />
              ))}
              {hidden.map((n, d) =>
                n ? (
                  <button
                    key={`m${d}`}
                    className="cal-more"
                    style={{ gridColumn: d + 1, gridRow: lanes + 2 }}
                    onClick={() => onShowDay(addDays(rowStart, d))}
                  >
                    {n} more
                  </button>
                ) : null,
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimeGridView({
  days,
  events,
  onOpen,
  onNewAt,
  onNewOnDay,
  onShowDay,
}: {
  days: DayValue[];
  events: CalendarEvent[];
  onOpen: (o: Occurrence) => void;
  onNewAt: (start: number) => void;
  onNewOnDay: (day: DayValue) => void;
  onShowDay: (day: DayValue) => void;
}) {
  const first = days[0]!;
  const count = days.length;
  const occurrences = useMemo(
    () => occurrencesBetween(events, first, addDays(first, count)),
    [events, first, count],
  );
  const bars = placeInLanes(occurrences.filter(isBar), first, count);
  const allDayLanes = bars.reduce((n, p) => Math.max(n, p.lane + 1), 0);
  const todayValue = today();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Open on the working day, or the first event if it's earlier
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const blocks = days.flatMap((d) => layoutDay(occurrences, d));
    const earliest = Math.min(8 * 60, ...blocks.map((b) => b.top));
    scrollRef.current?.scrollTo({
      top: Math.max(0, (earliest / 60 - 0.5) * HOUR_PX),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, count]);

  // Keep the header columns over the day columns, whatever the scroll bar
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !rootRef.current) return;
    rootRef.current.style.setProperty(
      "--cal-scrollbar",
      `${el.offsetWidth - el.clientWidth}px`,
    );
  });

  const columns = {
    gridTemplateColumns: `56px repeat(${count}, minmax(0, 1fr))`,
  };

  return (
    <div
      className={`cal-timegrid${count === 1 ? " is-day" : ""}`}
      ref={rootRef}
      style={{ "--cal-days": count } as React.CSSProperties}
    >
      <div className="cal-timegrid-head" style={columns}>
        <span />
        {days.map((day) => (
          <button
            key={day}
            className={`cal-col-head${day === todayValue ? " is-today" : ""}`}
            onClick={() => onShowDay(day)}
          >
            <span className="cal-col-weekday">
              {fmt(day, { weekday: "short" })}
            </span>
            <span className="cal-col-date">{new Date(day).getUTCDate()}</span>
          </button>
        ))}
      </div>
      <div className="cal-allday" style={columns}>
        <span className="cal-allday-label">All day</span>
        <div
          className="cal-allday-lanes"
          style={{
            gridColumn: `2 / span ${count}`,
            gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
            gridTemplateRows: `0 repeat(${Math.max(1, allDayLanes)}, 22px)`,
          }}
        >
          {days.map((day, i) => (
            <div
              key={day}
              className="cal-allday-cell"
              style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
              onClick={() => onNewOnDay(day)}
            />
          ))}
          {bars.map((p) => (
            <EventChip key={p.occurrence.key} placed={p} onOpen={onOpen} />
          ))}
        </div>
      </div>
      <div className="cal-timegrid-scroll" ref={scrollRef}>
        <div
          className="cal-timegrid-body"
          style={{ ...columns, height: 24 * HOUR_PX }}
        >
          <div className="cal-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * HOUR_PX }}>
                {h === 0
                  ? ""
                  : new Date(Date.UTC(2000, 0, 1, h)).toLocaleTimeString(
                      undefined,
                      {
                        hour: "numeric",
                        timeZone: "UTC",
                      },
                    )}
              </span>
            ))}
          </div>
          {days.map((day) => {
            const blocks = layoutDay(occurrences, day);
            return (
              <div
                key={day}
                className={`cal-day-col${day === todayValue ? " is-today" : ""}`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const minutes = ((e.clientY - rect.top) / HOUR_PX) * 60;
                  const slot = Math.floor(minutes / 30) * 30;
                  onNewAt(localZone.toUtc(day + slot * 60_000));
                }}
              >
                {blocks.map((b) => {
                  const o = b.occurrence;
                  const height = ((b.bottom - b.top) / 60) * HOUR_PX;
                  return (
                    <button
                      key={o.key}
                      className={`cal-block${height < 36 ? " is-short" : ""}`}
                      style={{
                        top: (b.top / 60) * HOUR_PX,
                        height: Math.max(18, height - 2),
                        left: `calc(${(b.column / b.columns) * 100}% + 2px)`,
                        width: `calc(${100 / b.columns}% - 4px)`,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(o);
                      }}
                      title={o.event.title}
                    >
                      <span className="cal-block-title">
                        {o.event.title || "(No title)"}
                        {isRecurring(o.event) && (
                          <Repeat
                            size={11}
                            className="cal-chip-repeat"
                            aria-label="Repeats"
                          />
                        )}
                      </span>
                      <span className="cal-block-time">
                        {height < 36
                          ? formatTime(o.start)
                          : `${formatTime(o.start)} – ${formatTime(o.end)}`}
                      </span>
                      {o.event.location && height >= 60 && (
                        <span className="cal-block-where">
                          {o.event.location}
                        </span>
                      )}
                    </button>
                  );
                })}
                {day === todayValue && (
                  <div
                    className="cal-now"
                    style={{ top: (clockMinutes(now, day) / 60) * HOUR_PX }}
                    aria-hidden
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function syncText(status: string, message: string | null): string {
  switch (status) {
    case "saving":
      return "Saving to your vault…";
    case "saved":
      return "Saved in your vault";
    case "pending":
    case "error":
      return message ?? "Waiting to save to your vault";
    default:
      return "Opening your vault…";
  }
}

/** Shifts a series by how far one of its occurrences moved, on its clock. */
function shiftSeries(series: CalendarEvent, from: number, to: number): number {
  if (series.allDay) return series.start + (to - from);
  const zone = zoneFor(series.tzid);
  return zone.toUtc(
    zone.toWall(series.start) + (zone.toWall(to) - zone.toWall(from)),
  );
}

export function CalendarApp() {
  const events = useSyncExternalStore(
    calendarStore.subscribe,
    calendarStore.list,
  );
  const weekStart = useMemo(() => firstDayOfWeek(), []);
  const [view, setViewState] = useState<View>(savedView);
  const [anchor, setAnchor] = useState<DayValue>(today);
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const zk = useZkState();
  const unlocked = zk.status === "unlocked";
  const vaultOpen = useVaultDialogOpen();
  const [loading, setLoading] = useState(false);
  // The vault copy has been read in (an import before that would be lost)
  const [vaultRead, setVaultRead] = useState(false);
  const sync = useSyncExternalStore(
    (cb) => calendarSync.subscribe(cb),
    () => calendarSync.getState(),
  );

  // A key kept on this device, or back from signing in on ZK Store
  useEffect(() => {
    void reconnect();
  }, []);

  // Once unlocked, read the calendar from the vault
  useEffect(() => {
    if (!unlocked) return;
    let cancelled = false;
    setLoading(true);
    loadFromVault()
      .catch((e) => {
        console.error("Couldn't read the calendar from the vault:", e);
        if (!cancelled) setToast("Couldn't read your calendar from the vault.");
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setVaultRead(true);
      });
    return () => {
      cancelled = true;
    };
  }, [unlocked, zk.vaultId]);

  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode */
    }
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const step = useCallback(
    (dir: 1 | -1) =>
      setAnchor((a) =>
        view === "month"
          ? addMonths(a, dir)
          : addDays(a, dir * (view === "week" ? 7 : 1)),
      ),
    [view],
  );

  const days = useMemo(() => {
    if (view === "day") return [anchor];
    const first = startOfWeek(anchor, weekStart);
    return Array.from({ length: 7 }, (_, i) => addDays(first, i));
  }, [view, anchor, weekStart]);

  const newEvent = (start: number, allDay: boolean) =>
    setDialog({ start, end: allDay ? start + DAY : start + 3600_000, allDay });

  const newNow = () => {
    // The next whole hour on the day in view
    const now = new Date();
    const hour = Math.min(23, now.getHours() + 1);
    newEvent(localZone.toUtc(anchor + hour * 3600_000), false);
  };

  const openOccurrence = (o: Occurrence) =>
    setDialog({ event: o.event, start: o.start, end: o.end, allDay: o.allDay });

  const saveDialog = (draft: EventDraft) => {
    if (!dialog) return;
    const { event } = dialog;
    if (!event) {
      calendarStore.create(draft);
      setToast(`Added “${draft.title || "(No title)"}”`);
    } else if (isRecurring(event)) {
      // Editing one occurrence edits the series by the same change
      const start = shiftSeries(event, dialog.start, draft.start);
      calendarStore.update(event.id, {
        ...draft,
        start,
        end: start + (draft.end - draft.start),
      });
    } else calendarStore.update(event.id, draft);
    setDialog(null);
  };

  const deleteFromDialog = (scope: "occurrence" | "series") => {
    if (!dialog?.event) return;
    if (scope === "occurrence")
      calendarStore.deleteOccurrence(dialog.event.id, dialog.start);
    else calendarStore.delete(dialog.event.id);
    setToast(`Deleted “${dialog.event.title || "(No title)"}”`);
    setDialog(null);
  };

  const exportOne = () => {
    if (!dialog?.event) return;
    const e = dialog.event;
    const series = calendarStore.seriesOf(e);
    const related = events.filter((x) => x.uid === e.uid);
    void saveFile(
      icsFileName(e.title || "Event"),
      serializeIcs(
        series ? [series, ...related.filter((x) => x !== series)] : related,
      ),
    );
  };

  const exportAll = () => {
    if (!events.length) {
      setToast("There are no events to export yet.");
      return;
    }
    void saveFile(
      icsFileName("Calendar"),
      serializeIcs(events, { name: "Desk Calendar" }),
    );
  };

  const importFiles = async (files: FileList | File[]) => {
    const list = [...files].filter(
      (f) =>
        /\.(ics|ical|ifb|icalendar)$/i.test(f.name) ||
        f.type === "text/calendar",
    );
    if (!list.length) {
      setToast("Choose an .ics calendar file.");
      return;
    }
    let added = 0;
    let updated = 0;
    const imported: CalendarEvent[] = [];
    for (const file of list) {
      try {
        const parsed = parseIcs(await file.text());
        const before = new Set(calendarStore.list().map((e) => e.id));
        const r = calendarStore.importEvents(parsed.events);
        added += r.added;
        updated += r.updated;
        imported.push(
          ...calendarStore
            .list()
            .filter(
              (e) =>
                !before.has(e.id) || parsed.events.some((p) => p.uid === e.uid),
            ),
        );
      } catch (e) {
        console.error("Couldn't read calendar file:", e);
        setToast(`Couldn't read “${file.name}”.`);
        return;
      }
    }
    const total = added + updated;
    if (!total) {
      setToast("No events found in that file.");
      return;
    }
    setToast(
      `Imported ${total} event${total === 1 ? "" : "s"}${updated ? ` (${updated} updated)` : ""}`,
    );
    // Show the imported events if none are in view
    const rangeStart =
      view === "month" ? monthGridStart(anchor, weekStart) : days[0]!;
    const rangeEnd =
      view === "month"
        ? addDays(rangeStart, 42)
        : addDays(days[days.length - 1]!, 1);
    if (!occurrencesBetween(imported, rangeStart, rangeEnd).length) {
      const starts = imported
        .filter((e) => e.recurrenceId === undefined)
        .map((e) => (e.allDay ? e.start : dayOfInstant(e.start)))
        .sort((a, b) => a - b);
      const upcoming =
        starts.find((s) => s >= today()) ?? starts[starts.length - 1];
      if (upcoming !== undefined) setAnchor(upcoming);
    }
  };

  // Desktop: an .ics double-clicked in the file manager arrives as ?file=.
  // It's imported once the vault is open and read, so it lands in the vault.
  const importFilesRef = useRef(importFiles);
  importFilesRef.current = importFiles;
  useEffect(() => {
    if (!IS_DESKTOP || !vaultRead) return;
    import("@desk/platform/desktopFiles")
      .then(({ takeFileFromAddress }) => takeFileFromAddress())
      .then(
        (file) => file && void importFilesRef.current([file]),
        (e) => {
          console.error("Couldn't open the calendar file:", e);
          setToast("Couldn't read that file.");
        },
      );
  }, [vaultRead]);

  // "Open with Calendar" in Drawers: /calendar?drawersFile=<id> or
  // ?vaultFile=<id>. Also imported once the vault is read; until it's
  // connected the address keeps the file, so it comes in after unlocking.
  useEffect(() => {
    if (!vaultRead) return;
    const target = fileFromAddress(window.location.search);
    if (!target) return;
    history.replaceState(history.state, "", withoutFile(window.location.href));
    readFileToImport(target).then(
      (file) => file && void importFilesRef.current([file]),
      (e) => {
        console.error("Couldn't open the file from Drawers:", e);
        setToast(
          e instanceof OpenFileError
            ? e.message
            : "Couldn't open this file from Drawers.",
        );
      },
    );
  }, [vaultRead]);

  // Keyboard: T today, M/W/D views, arrows move
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !unlocked ||
        dialog ||
        vaultOpen ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k === "t") setAnchor(today());
      else if (k === "m") setView("month");
      else if (k === "w") setView("week");
      else if (k === "d") setView("day");
      else if (k === "arrowleft") step(-1);
      else if (k === "arrowright") step(1);
      else if (k === "n" || k === "c") newNow();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const showDay = (day: DayValue) => {
    setAnchor(day);
    setView("day");
  };

  const footerRight = (
    <div className="cal-status-right">
      <InstallButton appId="calendar" />
      <ProductSwitcher currentProduct="calendar" />
    </div>
  );

  if (!unlocked)
    return (
      <>
        <div className="cal-app">
          <header className="cal-header">
            <h1 className="cal-brand">
              <CalendarDays size={20} /> <span>Calendar</span>
            </h1>
            <div className="cal-nav" />
            <ThemeButton />
          </header>
          <VaultConnectScreen
            appName="Calendar"
            icon={<CalendarDays size={32} />}
            appId="calendar"
            description="Your calendar is kept end-to-end encrypted in your ZK Store vault, so it's the same on every device you sign in on. Only you can read it."
            points={[
              "Encrypted on this device before it's saved",
              "Kept as a standard .ics file you can download any time",
            ]}
          />
          <footer className="cal-status-bar">
            <span>Needs your vault</span>
            {footerRight}
          </footer>
        </div>
      </>
    );

  return (
    <>
      <div
        className={`cal-app${dragging ? " is-dragging" : ""}`}
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length)
            void importFiles(e.dataTransfer.files);
        }}
      >
        <header className="cal-header">
          <h1 className="cal-brand">
            <CalendarDays size={20} /> <span>Calendar</span>
          </h1>
          <div className="cal-nav">
            <button
              className="cal-btn"
              onClick={() => setAnchor(today())}
              title="Today (T)"
            >
              Today
            </button>
            <button
              className="cal-icon-btn"
              onClick={() => step(-1)}
              aria-label="Previous"
              title="Previous"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              className="cal-icon-btn"
              onClick={() => step(1)}
              aria-label="Next"
              title="Next"
            >
              <ChevronRight size={20} />
            </button>
            <h2 className="cal-range">{rangeLabel(view, anchor, weekStart)}</h2>
          </div>
          <div className="cal-actions">
            <div className="cal-views" role="tablist" aria-label="View">
              {(["month", "week", "day"] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  className={view === v ? "is-on" : ""}
                  onClick={() => setView(v)}
                  title={`${v[0]!.toUpperCase()}${v.slice(1)} (${v[0]!.toUpperCase()})`}
                >
                  {v[0]!.toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>
            <button
              className="cal-icon-btn"
              onClick={() => fileRef.current?.click()}
              title="Import .ics file"
              aria-label="Import .ics file"
            >
              <Upload size={18} />
            </button>
            <button
              className="cal-icon-btn"
              onClick={exportAll}
              title="Export calendar (.ics)"
              aria-label="Export calendar as .ics"
            >
              <Download size={18} />
            </button>
            <VaultButton appName="Calendar" iconOnly />
            <ThemeButton />
            <button className="cal-btn is-primary cal-new" onClick={newNow}>
              <Plus size={18} /> <span>New event</span>
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".ics,text/calendar"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </header>

        <main className="cal-main">
          {view === "month" ? (
            <MonthView
              anchor={anchor}
              weekStart={weekStart}
              events={events}
              onOpen={openOccurrence}
              onNewOnDay={(day) => newEvent(day, true)}
              onShowDay={showDay}
            />
          ) : (
            <TimeGridView
              days={days}
              events={events}
              onOpen={openOccurrence}
              onNewAt={(start) => newEvent(start, false)}
              onNewOnDay={(day) => newEvent(day, true)}
              onShowDay={showDay}
            />
          )}
        </main>

        <button
          className="cal-fab"
          onClick={newNow}
          aria-label="New event"
          title="New event"
        >
          <Plus size={26} />
        </button>

        {dragging && (
          <div className="cal-drop" aria-hidden>
            <Upload size={32} />
            Drop an .ics file to import it
          </div>
        )}
        {toast && (
          <div className="cal-toast" role="status">
            {toast}
          </div>
        )}
        {dialog && (
          <EventDialog
            key={`${dialog.event?.id ?? "new"}@${dialog.start}`}
            target={dialog}
            onSave={saveDialog}
            onDelete={dialog.event ? deleteFromDialog : undefined}
            onExport={dialog.event ? exportOne : undefined}
            onClose={() => setDialog(null)}
          />
        )}

        <footer className="cal-status-bar">
          <span className={`cal-sync is-${sync.status}`}>
            {loading ? (
              "Opening your calendar…"
            ) : (
              <>
                {events.length} event{events.length === 1 ? "" : "s"} ·{" "}
                {syncText(sync.status, sync.message)}
              </>
            )}
          </span>
          {footerRight}
        </footer>
      </div>
    </>
  );
}
