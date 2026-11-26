// Where events go on screen: bars in lanes for the month grid and the
// all-day row, side-by-side columns for overlapping times in a day.
import {
  dayOfInstant,
  dayStartUtc,
  occurrenceDays,
  type DayValue,
  type Occurrence,
} from "./events";
import { DAY, localZone } from "./zones";

export { DAY };

export function addDays(day: DayValue, n: number): DayValue {
  return day + n * DAY;
}

export function weekdayOfDay(day: DayValue): number {
  return new Date(day).getUTCDay();
}

/** The first day of the week for the user's locale (0 Sunday, 1 Monday). */
export function firstDayOfWeek(locale?: string): number {
  try {
    const loc = new Intl.Locale(
      locale ??
        (typeof navigator !== "undefined" ? navigator.language : "en-GB"),
    ) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) return info.firstDay % 7;
    return loc.region === "US" || loc.baseName === "en" ? 0 : 1;
  } catch {
    return 1;
  }
}

export function startOfWeek(day: DayValue, weekStart: number): DayValue {
  return addDays(day, -((weekdayOfDay(day) - weekStart + 7) % 7));
}

export function startOfMonth(day: DayValue): DayValue {
  const d = new Date(day);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

export function addMonths(day: DayValue, n: number): DayValue {
  const d = new Date(day);
  const target = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1);
  const t = new Date(target);
  const dim = new Date(
    Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return Date.UTC(
    t.getUTCFullYear(),
    t.getUTCMonth(),
    Math.min(d.getUTCDate(), dim),
  );
}

/** The 6 weeks a month view shows. */
export function monthGridStart(day: DayValue, weekStart: number): DayValue {
  return startOfWeek(startOfMonth(day), weekStart);
}

/** True when an occurrence goes in a lane (all day, or across days). */
export function isBar(o: Occurrence): boolean {
  if (o.allDay) return true;
  const [first, last] = occurrenceDays(o);
  return last > first;
}

export interface Placed {
  occurrence: Occurrence;
  /** Column in the row, from 0 */
  col: number;
  span: number;
  lane: number;
  /** It started before this row / goes on after it */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * Lanes for a row of `days` days from `rowStart`: each occurrence takes the
 * lowest lane free on all of its days. Bars come first so they stay level
 * across the row.
 */
export function placeInLanes(
  occurrences: Occurrence[],
  rowStart: DayValue,
  days: number,
): Placed[] {
  const rowEnd = addDays(rowStart, days - 1);
  const items = occurrences
    .map((o) => ({ o, range: occurrenceDays(o), bar: isBar(o) }))
    .filter(({ range: [a, b] }) => b >= rowStart && a <= rowEnd)
    .sort((x, y) => {
      if (x.bar !== y.bar) return x.bar ? -1 : 1;
      if (x.range[0] !== y.range[0]) return x.range[0] - y.range[0];
      const lx = x.range[1] - x.range[0];
      const ly = y.range[1] - y.range[0];
      if (lx !== ly) return ly - lx;
      return x.o.start - y.o.start;
    });
  const taken: boolean[][] = [];
  const placed: Placed[] = [];
  for (const { o, range } of items) {
    const col = Math.max(0, Math.round((range[0] - rowStart) / DAY));
    const last = Math.min(days - 1, Math.round((range[1] - rowStart) / DAY));
    let lane = 0;
    for (; ; lane++) {
      taken[lane] ??= [];
      let free = true;
      for (let c = col; c <= last; c++) if (taken[lane]![c]) free = false;
      if (free) break;
    }
    for (let c = col; c <= last; c++) taken[lane]![c] = true;
    placed.push({
      occurrence: o,
      col,
      span: last - col + 1,
      lane,
      continuesBefore: range[0] < rowStart,
      continuesAfter: range[1] > rowEnd,
    });
  }
  return placed;
}

export interface TimedBlock {
  occurrence: Occurrence;
  /** Minutes from the start of the day */
  top: number;
  bottom: number;
  /** Column among overlapping events, and how many share the slot */
  column: number;
  columns: number;
}

/** Minutes after local midnight of `day` that an instant reads on the clock. */
export function clockMinutes(utc: number, day: DayValue): number {
  return (localZone.toWall(utc) - day) / 60_000;
}

/** Timed blocks for one day, overlapping ones side by side. */
export function layoutDay(
  occurrences: Occurrence[],
  day: DayValue,
): TimedBlock[] {
  const dayStart = dayStartUtc(day);
  const dayEnd = dayStartUtc(addDays(day, 1));
  const blocks = occurrences
    .filter((o) => !o.allDay && !isBar(o))
    .filter(
      (o) => o.start < dayEnd && (o.end > dayStart || o.start >= dayStart),
    )
    .filter((o) => dayOfInstant(o.start) === day)
    .map((o) => {
      const top = Math.max(0, clockMinutes(o.start, day));
      const end = Math.min(
        24 * 60,
        o.end >= dayEnd ? 24 * 60 : clockMinutes(o.end, day),
      );
      // Short events still get room for their title
      return {
        occurrence: o,
        top,
        bottom: Math.max(end, top + 20),
        column: 0,
        columns: 1,
      };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  let cluster: typeof blocks = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    for (const b of cluster) {
      let c = colEnds.findIndex((end) => end <= b.top);
      if (c === -1) c = colEnds.length;
      colEnds[c] = b.bottom;
      b.column = c;
    }
    for (const b of cluster) b.columns = colEnds.length;
    cluster = [];
  };
  for (const b of blocks) {
    if (b.top >= clusterEnd && cluster.length) flush();
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.bottom);
  }
  if (cluster.length) flush();
  return blocks;
}
