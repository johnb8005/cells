// Repeating events: the RRULE part of iCalendar (RFC 5545, section 3.3.10)
// that calendars actually write. FREQ DAILY, WEEKLY, MONTHLY and YEARLY
// with INTERVAL, COUNT, UNTIL, BYDAY (with "2TU" or "-1FR" ordinals),
// BYMONTHDAY, BYMONTH, BYSETPOS and WKST. Occurrences are worked out on
// the wall clock (see zones.ts), so DST changes don't move them.
import { DAY, type Wall } from "./zones";

export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export interface WeekdayNum {
  /** 0 Sunday … 6 Saturday */
  day: number;
  /** 2 for the second, -1 for the last; undefined for every one */
  n?: number;
}

export interface RRule {
  freq: Freq;
  interval: number;
  count?: number;
  /** UNTIL as written: "20261231", "20261231T235959Z" or floating */
  until?: string;
  byDay?: WeekdayNum[];
  byMonthDay?: number[];
  /** 1 January … 12 December */
  byMonth?: number[];
  bySetPos?: number[];
  /** First day of the week, 0 Sunday … 6 Saturday (MO unless given) */
  wkst: number;
}

export const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

function ints(value: string): number[] {
  return value
    .split(",")
    .map((v) => parseInt(v, 10))
    .filter((n) => Number.isFinite(n) && n !== 0);
}

/** Parses an RRULE value; null for a frequency we can't repeat by. */
export function parseRRule(value: string): RRule | null {
  const parts = new Map<string, string>();
  for (const part of value.replace(/^RRULE:/i, "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0)
      parts.set(
        part.slice(0, eq).trim().toUpperCase(),
        part.slice(eq + 1).trim(),
      );
  }
  const freq = parts.get("FREQ")?.toUpperCase();
  if (
    freq !== "DAILY" &&
    freq !== "WEEKLY" &&
    freq !== "MONTHLY" &&
    freq !== "YEARLY"
  )
    return null;
  const rule: RRule = {
    freq,
    interval: Math.max(1, parseInt(parts.get("INTERVAL") ?? "1", 10) || 1),
    wkst: 1,
  };
  const count = parseInt(parts.get("COUNT") ?? "", 10);
  if (count > 0) rule.count = count;
  const until = parts.get("UNTIL");
  if (until) rule.until = until;
  const byDay = parts.get("BYDAY");
  if (byDay) {
    const days: WeekdayNum[] = [];
    for (const item of byDay.split(",")) {
      const m = item
        .trim()
        .toUpperCase()
        .match(/^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/);
      if (!m) continue;
      const day = WEEKDAYS.indexOf(m[2] as (typeof WEEKDAYS)[number]);
      const n = m[1] ? parseInt(m[1], 10) : undefined;
      days.push(n ? { day, n } : { day });
    }
    if (days.length) rule.byDay = days;
  }
  const byMonthDay = parts.get("BYMONTHDAY");
  if (byMonthDay) rule.byMonthDay = ints(byMonthDay);
  const byMonth = parts.get("BYMONTH");
  if (byMonth) rule.byMonth = ints(byMonth).filter((m) => m >= 1 && m <= 12);
  const bySetPos = parts.get("BYSETPOS");
  if (bySetPos) rule.bySetPos = ints(bySetPos);
  const wkst = WEEKDAYS.indexOf(
    (parts.get("WKST") ?? "MO").toUpperCase() as (typeof WEEKDAYS)[number],
  );
  if (wkst >= 0) rule.wkst = wkst;
  for (const key of ["byMonthDay", "byMonth", "bySetPos"] as const)
    if (rule[key]?.length === 0) delete rule[key];
  return rule;
}

/** The RRULE value for a rule (without the "RRULE:" name). */
export function formatRRule(rule: RRule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.count) parts.push(`COUNT=${rule.count}`);
  if (rule.until) parts.push(`UNTIL=${rule.until}`);
  if (rule.byDay)
    parts.push(
      `BYDAY=${rule.byDay.map((d) => `${d.n ?? ""}${WEEKDAYS[d.day]}`).join(",")}`,
    );
  if (rule.byMonthDay) parts.push(`BYMONTHDAY=${rule.byMonthDay.join(",")}`);
  if (rule.byMonth) parts.push(`BYMONTH=${rule.byMonth.join(",")}`);
  if (rule.bySetPos) parts.push(`BYSETPOS=${rule.bySetPos.join(",")}`);
  if (rule.wkst !== 1) parts.push(`WKST=${WEEKDAYS[rule.wkst]}`);
  return parts.join(";");
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

function weekdayOf(wall: Wall): number {
  return new Date(wall).getUTCDay();
}

/** Day numbers (1-based) in a month that a rule picks. */
function monthDays(
  year: number,
  month0: number,
  rule: RRule,
  defaultDay: number,
): number[] {
  const dim = daysInMonth(year, month0);
  let fromMonthDay: Set<number> | null = null;
  if (rule.byMonthDay) {
    fromMonthDay = new Set();
    for (const n of rule.byMonthDay) {
      const d = n > 0 ? n : dim + n + 1;
      if (d >= 1 && d <= dim) fromMonthDay.add(d);
    }
  }
  let fromDay: Set<number> | null = null;
  if (rule.byDay) {
    fromDay = new Set();
    const first = new Date(Date.UTC(year, month0, 1)).getUTCDay();
    for (const { day, n } of rule.byDay) {
      const all: number[] = [];
      for (let d = 1 + ((day - first + 7) % 7); d <= dim; d += 7) all.push(d);
      if (n === undefined) all.forEach((d) => fromDay!.add(d));
      else {
        const d = n > 0 ? all[n - 1] : all[all.length + n];
        if (d) fromDay.add(d);
      }
    }
  }
  let days: number[];
  if (fromMonthDay && fromDay)
    days = [...fromMonthDay].filter((d) => fromDay!.has(d));
  else if (fromMonthDay) days = [...fromMonthDay];
  else if (fromDay) days = [...fromDay];
  else days = defaultDay <= dim ? [defaultDay] : [];
  return days.sort((a, b) => a - b);
}

/** Days of a year picked by BYDAY ordinals with no BYMONTH ("20MO"). */
function yearDays(year: number, rule: RRule): Wall[] {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const out = new Set<Wall>();
  for (const { day, n } of rule.byDay!) {
    const all: Wall[] = [];
    for (
      let d = start + ((day - weekdayOf(start) + 7) % 7) * DAY;
      d < end;
      d += 7 * DAY
    )
      all.push(d);
    if (n === undefined) all.forEach((d) => out.add(d));
    else {
      const d = n > 0 ? all[n - 1] : all[all.length + n];
      if (d !== undefined) out.add(d);
    }
  }
  return [...out];
}

function applySetPos(days: Wall[], setPos?: number[]): Wall[] {
  if (!setPos) return days;
  const picked = new Set<Wall>();
  for (const p of setPos) {
    const d = p > 0 ? days[p - 1] : days[days.length + p];
    if (d !== undefined) picked.add(d);
  }
  return [...picked].sort((a, b) => a - b);
}

/** The days (wall midnights) one period of the rule covers, in order. */
function periodDays(rule: RRule, k: number, dtstart: Wall): Wall[] {
  const start = new Date(dtstart);
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const d = start.getUTCDate();
  const dayStart = Date.UTC(y, m, d);
  let days: Wall[];
  switch (rule.freq) {
    case "DAILY": {
      days = [dayStart + k * rule.interval * DAY];
      break;
    }
    case "WEEKLY": {
      const weekStart =
        dayStart - ((weekdayOf(dayStart) - rule.wkst + 7) % 7) * DAY;
      const ws = weekStart + k * rule.interval * 7 * DAY;
      const weekdays = rule.byDay
        ? [...new Set(rule.byDay.map((b) => b.day))]
        : [weekdayOf(dayStart)];
      days = weekdays
        .map((wd) => ws + ((wd - rule.wkst + 7) % 7) * DAY)
        .sort((a, b) => a - b);
      break;
    }
    case "MONTHLY": {
      const total = m + k * rule.interval;
      const year = y + Math.floor(total / 12);
      const month0 = ((total % 12) + 12) % 12;
      days = monthDays(year, month0, rule, d).map((n) =>
        Date.UTC(year, month0, n),
      );
      break;
    }
    case "YEARLY": {
      const year = y + k * rule.interval;
      if (rule.byMonth) {
        days = rule.byMonth
          .slice()
          .sort((a, b) => a - b)
          .flatMap((mo) =>
            monthDays(year, mo - 1, rule, d).map((n) =>
              Date.UTC(year, mo - 1, n),
            ),
          );
      } else if (rule.byDay && !rule.byMonthDay) {
        days = yearDays(year, rule).sort((a, b) => a - b);
      } else if (rule.byMonthDay) {
        days = Array.from({ length: 12 }, (_, mo) =>
          monthDays(year, mo, rule, d).map((n) => Date.UTC(year, mo, n)),
        ).flat();
      } else {
        days = d <= daysInMonth(year, m) ? [Date.UTC(year, m, d)] : [];
      }
      break;
    }
  }
  // Limits that narrow the daily and weekly expansions
  if (rule.freq === "DAILY" || rule.freq === "WEEKLY") {
    if (rule.byMonth)
      days = days.filter((w) =>
        rule.byMonth!.includes(new Date(w).getUTCMonth() + 1),
      );
  }
  if (rule.freq === "DAILY") {
    if (rule.byDay)
      days = days.filter((w) =>
        rule.byDay!.some((b) => b.day === weekdayOf(w)),
      );
    if (rule.byMonthDay)
      days = days.filter((w) => {
        const date = new Date(w);
        const dim = daysInMonth(date.getUTCFullYear(), date.getUTCMonth());
        return rule.byMonthDay!.some(
          (n) => (n > 0 ? n : dim + n + 1) === date.getUTCDate(),
        );
      });
  }
  if (rule.freq === "MONTHLY" && rule.byMonth)
    days = days.filter((w) =>
      rule.byMonth!.includes(new Date(w).getUTCMonth() + 1),
    );
  return applySetPos(days, rule.bySetPos);
}

/** The first day (wall midnight) of period k. */
function periodStart(rule: RRule, k: number, dtstart: Wall): Wall {
  const start = new Date(dtstart);
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const dayStart = Date.UTC(y, m, start.getUTCDate());
  switch (rule.freq) {
    case "DAILY":
      return dayStart + k * rule.interval * DAY;
    case "WEEKLY":
      return (
        dayStart -
        ((weekdayOf(dayStart) - rule.wkst + 7) % 7) * DAY +
        k * rule.interval * 7 * DAY
      );
    case "MONTHLY":
      return Date.UTC(y, m + k * rule.interval, 1);
    case "YEARLY":
      return Date.UTC(y + k * rule.interval, 0, 1);
  }
}

/** How far a period can be from the start before we give up looking. */
const MAX_PERIODS = 50_000;

/**
 * The start of every occurrence, on the wall clock, in order: the first
 * is always dtstart (RFC 5545 counts it as the first), then the rule's
 * dates at dtstart's time of day. Stops after COUNT, after `until`
 * (inclusive) or once past `stopAfter`.
 */
export function* expandWall(
  rule: RRule,
  dtstart: Wall,
  until: Wall | null,
  stopAfter: Wall,
): Generator<Wall> {
  const timeOfDay = ((dtstart % DAY) + DAY) % DAY;
  let emitted = 0;
  const limit = rule.count ?? Infinity;
  const end = until === null ? stopAfter : Math.min(until, stopAfter);
  if (dtstart > end) return;
  yield dtstart;
  emitted++;
  for (let k = 0; k < MAX_PERIODS && emitted < limit; k++) {
    // A period that starts past the end can't hold anything later
    if (periodStart(rule, k, dtstart) > end) return;
    const days = periodDays(rule, k, dtstart);
    for (const day of days) {
      const at = day + timeOfDay;
      if (at <= dtstart) continue;
      if (at > end) return;
      yield at;
      if (++emitted >= limit) return;
    }
  }
}

const ORDINALS: Record<number, string> = {
  1: "first",
  2: "second",
  3: "third",
  4: "fourth",
  5: "fifth",
  [-1]: "last",
};

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function list(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "Every week on Monday and Wednesday", for the event editor. */
export function describeRRule(rule: RRule): string {
  const unit = {
    DAILY: "day",
    WEEKLY: "week",
    MONTHLY: "month",
    YEARLY: "year",
  }[rule.freq];
  let text =
    rule.interval > 1 ? `Every ${rule.interval} ${unit}s` : `Every ${unit}`;
  if (rule.freq === "DAILY" && rule.interval === 1) text = "Every day";
  if (rule.byDay) {
    const weekdays = rule.byDay
      .filter((b) => b.n === undefined)
      .map((b) => b.day);
    const isWorkweek =
      weekdays.length === 5 &&
      [1, 2, 3, 4, 5].every((d) => weekdays.includes(d));
    const named = rule.byDay.map((b) =>
      b.n !== undefined
        ? `the ${ORDINALS[b.n] ?? `${b.n}th`} ${DAY_NAMES[b.day]}`
        : DAY_NAMES[b.day]!,
    );
    text +=
      isWorkweek && rule.byDay.length === 5
        ? " on weekdays"
        : ` on ${list(named)}`;
  }
  if (rule.byMonthDay)
    text += ` on day ${list(rule.byMonthDay.map((n) => (n === -1 ? "last" : String(n))))}`;
  if (rule.byMonth && rule.freq === "YEARLY") {
    const months = rule.byMonth.map((m) =>
      new Date(Date.UTC(2000, m - 1, 1)).toLocaleString("en-US", {
        month: "long",
        timeZone: "UTC",
      }),
    );
    text += ` in ${list(months)}`;
  }
  if (rule.count) text += `, ${rule.count} times`;
  else if (rule.until) {
    const m = rule.until.match(/^(\d{4})(\d{2})(\d{2})/);
    if (m)
      text += `, until ${new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`;
  }
  return text;
}
