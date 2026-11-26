// Calendar events and the occurrences a view shows.
//
// Times are milliseconds. A timed event's start and end are instants (UTC).
// An all-day event's are dates: midnight UTC of the first day, and of the
// day after the last (the end is exclusive, as in iCalendar), so an all-day
// event stays on the same dates whatever zone the device is in.
import { expandWall, parseRRule } from "./recurrence";
import {
  DAY,
  localZone,
  utcZone,
  zoneFor,
  type Wall,
  type Zone,
} from "./zones";

export interface CalendarEvent {
  id: string;
  /** iCalendar UID; overrides of one occurrence share their series' UID */
  uid: string;
  title: string;
  allDay: boolean;
  start: number;
  end: number;
  /** IANA zone whose wall clock the event repeats on */
  tzid?: string;
  location: string;
  notes: string;
  /** RRULE value, e.g. "FREQ=WEEKLY;BYDAY=MO,WE" */
  rrule?: string;
  /** Extra occurrence starts (RDATE) */
  rdates?: number[];
  /** Occurrence starts left out of the series (EXDATE) */
  exdates?: number[];
  /** Set on a changed occurrence: the start it replaces in its series */
  recurrenceId?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Occurrence {
  event: CalendarEvent;
  start: number;
  end: number;
  allDay: boolean;
  /** Unique per occurrence, for React keys */
  key: string;
}

/** A local calendar day as a date value: midnight UTC of that date. */
export type DayValue = number;

export function dayValue(date: Date): DayValue {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The local Date at midnight of a day value. */
export function dayToLocalDate(day: DayValue): Date {
  const d = new Date(day);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** The instant a local day starts. */
export function dayStartUtc(day: DayValue): number {
  return localZone.toUtc(day);
}

/** The local day an instant falls on. */
export function dayOfInstant(utc: number): DayValue {
  const wall = localZone.toWall(utc);
  return wall - (((wall % DAY) + DAY) % DAY);
}

function untilWall(until: string, zone: Zone, allDay: boolean): Wall | null {
  const m = until.match(
    /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/,
  );
  if (!m) return null;
  const date = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!);
  if (!m[4]) return allDay ? date : date + DAY - 1;
  const wall = date + ((+m[4] * 60 + +m[5]!) * 60 + +m[6]!) * 1000;
  if (allDay) return wall - (wall % DAY);
  return m[7] ? zone.toWall(wall) : wall;
}

/** True when the event repeats. */
export function isRecurring(event: CalendarEvent): boolean {
  return !!event.rrule || !!event.rdates?.length;
}

/** Occurrences that touch the half-open interval [from, to). */
function occurrencesOf(
  event: CalendarEvent,
  from: number,
  to: number,
  replaced: Set<number> | undefined,
): Occurrence[] {
  const duration = Math.max(0, event.end - event.start);
  const out: Occurrence[] = [];
  const excluded = new Set(event.exdates ?? []);
  replaced?.forEach((s) => excluded.add(s));
  const push = (start: number) => {
    if (excluded.has(start)) return;
    const end = start + duration;
    // A zero-length event still shows at its start
    if (start < to && (end > from || (duration === 0 && start >= from)))
      out.push({
        event,
        start,
        end,
        allDay: event.allDay,
        key: `${event.id}@${start}`,
      });
  };

  const rule = event.rrule ? parseRRule(event.rrule) : null;
  if (!rule) push(event.start);
  else {
    const zone = event.allDay ? utcZone : zoneFor(event.tzid);
    const dtstart = zone.toWall(event.start);
    const until = rule.until ? untilWall(rule.until, zone, event.allDay) : null;
    // The clock can be a day ahead of UTC; look a little past the end
    const stopAfter = zone.toWall(to) + DAY;
    for (const wall of expandWall(rule, dtstart, until, stopAfter)) {
      const start = event.allDay ? wall : zone.toUtc(wall);
      if (start >= to) break;
      push(start);
    }
  }
  for (const rdate of event.rdates ?? [])
    if (rdate !== event.start) push(rdate);
  return out;
}

/**
 * Every occurrence of the events on local days [fromDay, toDay), sorted:
 * all-day first, then by start, then longest first.
 */
export function occurrencesBetween(
  events: CalendarEvent[],
  fromDay: DayValue,
  toDay: DayValue,
): Occurrence[] {
  // Changed occurrences replace the series' own on that start
  const replaced = new Map<string, Set<number>>();
  for (const e of events)
    if (e.recurrenceId !== undefined) {
      let set = replaced.get(e.uid);
      if (!set) replaced.set(e.uid, (set = new Set()));
      set.add(e.recurrenceId);
    }
  const fromUtc = dayStartUtc(fromDay);
  const toUtc = dayStartUtc(toDay);
  const out: Occurrence[] = [];
  for (const e of events) {
    const [from, to] = e.allDay ? [fromDay, toDay] : [fromUtc, toUtc];
    out.push(
      ...occurrencesOf(
        e,
        from,
        to,
        e.recurrenceId === undefined ? replaced.get(e.uid) : undefined,
      ),
    );
  }
  return out.sort(compareOccurrences);
}

export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const as = a.allDay ? a.start : dayOfInstant(a.start);
  const bs = b.allDay ? b.start : dayOfInstant(b.start);
  if (a.allDay && as !== bs) return as - bs;
  if (a.start !== b.start) return a.start - b.start;
  if (a.end !== b.end) return b.end - a.end;
  return a.event.title.localeCompare(b.event.title);
}

/** The local days an occurrence covers, first to last (inclusive). */
export function occurrenceDays(o: Occurrence): [DayValue, DayValue] {
  if (o.allDay) return [o.start, Math.max(o.start, o.end - DAY)];
  const first = dayOfInstant(o.start);
  // Ending exactly at midnight doesn't put it on the next day
  const last = o.end > o.start ? dayOfInstant(o.end - 1) : first;
  return [first, Math.max(first, last)];
}
