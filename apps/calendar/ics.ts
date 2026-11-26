// iCalendar (.ics, RFC 5545): the file every calendar app imports and
// exports. Reading takes what Google Calendar, Outlook and Apple Calendar
// write: folded lines, escaped text, dates, UTC and zoned times (IANA,
// Windows and VTIMEZONE-defined zones), DURATION, RRULE, RDATE, EXDATE and
// changed or cancelled occurrences (RECURRENCE-ID). Writing produces a
// VCALENDAR those apps read back, with a VTIMEZONE for each zone used.
import type { CalendarEvent } from "./events";
import { parseRRule, WEEKDAYS, expandWall } from "./recurrence";
import {
  DAY,
  ianaNameFor,
  localZone,
  offsetMinutes,
  zoneFor,
  type Wall,
  type Zone,
} from "./zones";

export interface Property {
  name: string;
  params: Record<string, string>;
  value: string;
}

export interface Component {
  name: string;
  props: Property[];
  children: Component[];
}

/** An event read from a file, before it's given a store id. */
export type ImportedEvent = Omit<
  CalendarEvent,
  "id" | "createdAt" | "updatedAt"
> & {
  createdAt?: number;
  updatedAt?: number;
};

export interface ParsedCalendar {
  name?: string;
  events: ImportedEvent[];
}

/** Splits a property line into name, parameters and value. */
export function parseLine(line: string): Property | null {
  let i = 0;
  const readName = () => {
    const start = i;
    while (
      i < line.length &&
      line[i] !== ";" &&
      line[i] !== ":" &&
      line[i] !== "="
    )
      i++;
    return line.slice(start, i);
  };
  const name = readName().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  while (line[i] === ";") {
    i++;
    const key = readName().toUpperCase();
    if (line[i] !== "=") continue;
    i++;
    const values: string[] = [];
    for (;;) {
      if (line[i] === '"') {
        const close = line.indexOf('"', i + 1);
        const end = close === -1 ? line.length : close;
        values.push(line.slice(i + 1, end));
        i = end + 1;
      } else {
        const start = i;
        while (
          i < line.length &&
          line[i] !== ";" &&
          line[i] !== ":" &&
          line[i] !== ","
        )
          i++;
        values.push(line.slice(start, i));
      }
      if (line[i] === ",") i++;
      else break;
    }
    params[key] = values.join(",");
  }
  if (line[i] !== ":") return null;
  return { name, params, value: line.slice(i + 1) };
}

/** Reads the components of a file (usually one VCALENDAR). */
export function parseComponents(text: string): Component[] {
  const lines = text
    .replace(/^﻿/, "")
    // Unfold: a line break followed by a space or tab continues the line
    .replace(/\r?\n[ \t]/g, "")
    .split(/\r?\n|\r/);
  const roots: Component[] = [];
  const stack: Component[] = [];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const prop = parseLine(raw);
    if (!prop) continue;
    if (prop.name === "BEGIN") {
      const c: Component = {
        name: prop.value.trim().toUpperCase(),
        props: [],
        children: [],
      };
      (stack.length ? stack[stack.length - 1]!.children : roots).push(c);
      stack.push(c);
    } else if (prop.name === "END") {
      const name = prop.value.trim().toUpperCase();
      // Close back to the matching BEGIN, forgiving a missing END
      const at = stack.map((c) => c.name).lastIndexOf(name);
      if (at >= 0) stack.length = at;
    } else if (stack.length) stack[stack.length - 1]!.props.push(prop);
  }
  return roots;
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, c: string) =>
    c === "n" || c === "N" ? "\n" : c,
  );
}

export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** Descriptions from Google can be HTML; notes are plain text. */
function plainNotes(text: string): string {
  if (!/<\/?(br|p|div|a|b|i|u|span|ul|ol|li)\b/i.test(text)) return text;
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "PT1H30M" → milliseconds (negative allowed). */
export function parseDuration(value: string): number | null {
  const m = value
    .trim()
    .toUpperCase()
    .match(
      /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/,
    );
  if (!m) return null;
  const [, sign, w, d, h, min, s] = m;
  const ms =
    ((+(w ?? 0) * 7 + +(d ?? 0)) * 24 * 3600 +
      +(h ?? 0) * 3600 +
      +(min ?? 0) * 60 +
      +(s ?? 0)) *
    1000;
  return sign === "-" ? -ms : ms;
}

function parseOffset(value: string): number | null {
  const m = value.trim().match(/^([+-])(\d{2})(\d{2})(\d{2})?$/);
  if (!m) return null;
  const minutes = +m[2]! * 60 + +m[3]!;
  return (m[1] === "-" ? -minutes : minutes) * 60_000;
}

interface DateValue {
  /** Instant for times; date value (midnight UTC) for dates */
  ms: number;
  allDay: boolean;
  /** Set when the time was in a zone the device knows by name */
  tzid?: string;
}

const DATE_TIME = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/;

/** A zone defined in the file by a VTIMEZONE, for zones with no IANA name. */
function vtimezoneZone(c: Component): Zone | null {
  const rules = c.children
    .filter((x) => x.name === "STANDARD" || x.name === "DAYLIGHT")
    .map((x) => {
      const get = (n: string) => x.props.find((p) => p.name === n)?.value;
      const from = parseOffset(get("TZOFFSETFROM") ?? "");
      const to = parseOffset(get("TZOFFSETTO") ?? "");
      const start = (get("DTSTART") ?? "").match(DATE_TIME);
      if (to === null || !start) return null;
      const dtstart = Date.UTC(
        +start[1]!,
        +start[2]! - 1,
        +start[3]!,
        +(start[4] ?? 0),
        +(start[5] ?? 0),
        +(start[6] ?? 0),
      );
      const rrule = get("RRULE");
      const rdates = x.props
        .filter((p) => p.name === "RDATE")
        .flatMap((p) => p.value.split(","))
        .map((v) => v.match(DATE_TIME))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m) =>
          Date.UTC(
            +m[1]!,
            +m[2]! - 1,
            +m[3]!,
            +(m[4] ?? 0),
            +(m[5] ?? 0),
            +(m[6] ?? 0),
          ),
        );
      return {
        from: from ?? to,
        to,
        dtstart,
        rule: rrule ? parseRRule(rrule) : null,
        rdates,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (!rules.length) return null;

  const offsetAtWall = (wall: Wall): number => {
    let best: { onset: number; offset: number } | null = null;
    let earliest: { onset: number; offset: number } | null = null;
    for (const r of rules) {
      const onsets = [r.dtstart, ...r.rdates];
      if (r.rule) {
        let until: Wall | null = null;
        const u = r.rule.until?.match(DATE_TIME);
        if (u)
          until =
            Date.UTC(
              +u[1]!,
              +u[2]! - 1,
              +u[3]!,
              +(u[4] ?? 23),
              +(u[5] ?? 59),
              +(u[6] ?? 59),
            ) + (u[7] ? r.from : 0);
        let last: number | null = null;
        for (const at of expandWall(r.rule, r.dtstart, until, wall)) last = at;
        if (last !== null) onsets.push(last);
      }
      for (const onset of onsets) {
        if (!earliest || onset < earliest.onset)
          earliest = { onset, offset: r.from };
        if (onset <= wall && (!best || onset > best.onset))
          best = { onset, offset: r.to };
      }
    }
    return (best ?? earliest)!.offset;
  };
  return {
    toUtc: (wall) => wall - offsetAtWall(wall),
    toWall: (utc) => utc + offsetAtWall(utc + offsetAtWall(utc)),
  };
}

function parseDateValue(
  prop: Property,
  zones: Map<string, { iana?: string; zone: Zone | null }>,
  raw = prop.value,
): DateValue | null {
  const m = raw.trim().match(DATE_TIME);
  if (!m) return null;
  const date = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!);
  if (prop.params.VALUE === "DATE" || !m[4]) return { ms: date, allDay: true };
  const wall = date + ((+m[4] * 60 + +m[5]!) * 60 + +(m[6] ?? 0)) * 1000;
  if (m[7]) return { ms: wall, allDay: false };
  const tzid = prop.params.TZID;
  if (tzid) {
    const known = zones.get(tzid);
    const iana = known ? known.iana : ianaNameFor(tzid);
    if (iana)
      return { ms: zoneFor(iana).toUtc(wall), allDay: false, tzid: iana };
    if (known?.zone) return { ms: known.zone.toUtc(wall), allDay: false };
  }
  // Floating time: the same clock time wherever you are
  return { ms: localZone.toUtc(wall), allDay: false };
}

function dateList(
  props: Property[],
  name: string,
  zones: Map<string, { iana?: string; zone: Zone | null }>,
): DateValue[] {
  return props
    .filter((p) => p.name === name)
    .flatMap((p) =>
      p.value
        .split(",")
        .map((v) => parseDateValue(p, zones, v))
        .filter((d): d is DateValue => d !== null),
    );
}

function newUid(): string {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${id}@desk`;
}

/**
 * Reads an .ics file. Events it can't place in time are skipped; cancelled
 * occurrences are left out of their series.
 */
export function parseIcs(text: string): ParsedCalendar {
  const roots = parseComponents(text);
  const calendars = roots.filter((c) => c.name === "VCALENDAR");
  const all = calendars.length ? calendars : roots;
  const result: ParsedCalendar = { events: [] };
  const cancelled: { uid: string; at: number }[] = [];

  for (const cal of all) {
    const name = cal.props.find((p) => p.name === "X-WR-CALNAME")?.value;
    if (name && !result.name) result.name = unescapeText(name);

    const zones = new Map<string, { iana?: string; zone: Zone | null }>();
    for (const tz of cal.children.filter((c) => c.name === "VTIMEZONE")) {
      const id = tz.props.find((p) => p.name === "TZID")?.value;
      if (!id) continue;
      const location = tz.props.find((p) => p.name === "X-LIC-LOCATION")?.value;
      const iana =
        ianaNameFor(id) ?? (location ? ianaNameFor(location) : undefined);
      zones.set(id, { iana, zone: iana ? null : vtimezoneZone(tz) });
    }

    for (const ev of cal.children.filter((c) => c.name === "VEVENT")) {
      const get = (n: string) => ev.props.find((p) => p.name === n);
      const text = (n: string) => {
        const p = get(n);
        return p ? unescapeText(p.value) : "";
      };
      const dtstartProp = get("DTSTART");
      if (!dtstartProp) continue;
      const start = parseDateValue(dtstartProp, zones);
      if (!start) continue;
      const uid = text("UID") || newUid();
      const status = text("STATUS").toUpperCase();
      const recurrenceProp = get("RECURRENCE-ID");
      const recurrence = recurrenceProp
        ? parseDateValue(recurrenceProp, zones)
        : null;
      if (status === "CANCELLED") {
        if (recurrence) cancelled.push({ uid, at: recurrence.ms });
        continue;
      }

      let end: number | null = null;
      const dtendProp = get("DTEND");
      const dtend = dtendProp ? parseDateValue(dtendProp, zones) : null;
      if (dtend)
        end = start.allDay && !dtend.allDay ? dayOf(dtend.ms) : dtend.ms;
      else {
        const duration = get("DURATION");
        const ms = duration ? parseDuration(duration.value) : null;
        if (ms !== null) end = start.ms + ms;
      }
      if (start.allDay) {
        if (end === null || end <= start.ms) end = start.ms + DAY;
        else end = Math.ceil((end - start.ms) / DAY) * DAY + start.ms;
      } else if (end === null || end < start.ms) end = start.ms;

      // Dates in EXDATE for a timed series mean that day's occurrence
      const timeOfDay = (wallOf: Zone) => {
        const w = wallOf.toWall(start.ms);
        return ((w % DAY) + DAY) % DAY;
      };
      const zone = zoneFor(start.tzid);
      const asOccurrence = (d: DateValue) =>
        start.allDay
          ? d.allDay
            ? d.ms
            : dayOf(d.ms)
          : d.allDay
            ? zone.toUtc(d.ms + timeOfDay(zone))
            : d.ms;

      const rruleProp = get("RRULE");
      const rrule =
        rruleProp && parseRRule(rruleProp.value)
          ? rruleProp.value.trim()
          : undefined;
      const exdates = dateList(ev.props, "EXDATE", zones).map(asOccurrence);
      const rdates = dateList(ev.props, "RDATE", zones).map(asOccurrence);
      const stamp = (n: string) => {
        const p = get(n);
        const d = p ? parseDateValue(p, zones) : null;
        return d?.ms;
      };

      const event: ImportedEvent = {
        uid,
        title: text("SUMMARY"),
        allDay: start.allDay,
        start: start.ms,
        end,
        location: text("LOCATION"),
        notes: plainNotes(text("DESCRIPTION")),
      };
      if (start.tzid && !start.allDay) event.tzid = start.tzid;
      if (rrule && !recurrence) event.rrule = rrule;
      if (exdates.length && !recurrence) event.exdates = exdates;
      if (rdates.length && !recurrence) event.rdates = rdates;
      if (recurrence) event.recurrenceId = asOccurrence(recurrence);
      const created = stamp("CREATED");
      const modified = stamp("LAST-MODIFIED") ?? stamp("DTSTAMP");
      if (created !== undefined) event.createdAt = created;
      if (modified !== undefined) event.updatedAt = modified;
      result.events.push(event);
    }
  }

  // A cancelled occurrence comes off its series
  for (const { uid, at } of cancelled) {
    const series = result.events.find(
      (e) => e.uid === uid && e.recurrenceId === undefined,
    );
    if (!series) continue;
    const occurrence = series.allDay ? dayOf(at) : at;
    if (!series.exdates?.includes(occurrence))
      series.exdates = [...(series.exdates ?? []), occurrence];
  }
  return result;
}

/** The date (midnight UTC) of an instant's UTC day. */
function dayOf(ms: number): number {
  return ms - (((ms % DAY) + DAY) % DAY);
}

// Writing

const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, "0");

function formatDate(date: number): string {
  const d = new Date(date);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

/** Wall clock or UTC instant as 20261126T093000 (Z appended by callers). */
function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${formatDate(ms)}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function formatOffset(minutes: number): string {
  return `${minutes < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(minutes) / 60))}${pad(Math.abs(minutes) % 60)}`;
}

/** Folds a content line at 75 octets, as RFC 5545 asks. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    const max = out.length === 0 ? 75 : 74;
    if (size + bytes > max) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += bytes;
  }
  out.push(current);
  return out.join("\r\n ");
}

function dateProp(name: string, ms: number, event: CalendarEvent): string {
  if (event.allDay) return `${name};VALUE=DATE:${formatDate(ms)}`;
  if (event.tzid && event.tzid !== "UTC")
    return `${name};TZID=${event.tzid}:${formatDateTime(zoneFor(event.tzid).toWall(ms))}`;
  return `${name}:${formatDateTime(ms)}Z`;
}

function dateListProp(
  name: string,
  list: number[],
  event: CalendarEvent,
): string {
  const [head] = dateProp(name, list[0]!, event).split(":");
  const values = list.map((ms) => dateProp(name, ms, event).split(":")[1]);
  return `${head}:${values.join(",")}`;
}

interface Transition {
  /** The instant the clocks change */
  utc: number;
  from: number;
  to: number;
}

/** The (usually two) clock changes of a zone in a year. */
function transitions(tz: string, year: number): Transition[] {
  const zone = zoneFor(tz);
  const out: Transition[] = [];
  let prev = Date.UTC(year, 0, 1);
  let prevOffset = offsetMinutes(zone, prev);
  for (let day = 1; day <= 366; day++) {
    const at = Date.UTC(year, 0, 1) + day * DAY;
    const offset = offsetMinutes(zone, at);
    if (offset !== prevOffset) {
      // Narrow down to the minute
      let lo = prev;
      let hi = at;
      while (hi - lo > 60_000) {
        const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
        if (offsetMinutes(zone, mid) === prevOffset) lo = mid;
        else hi = mid;
      }
      out.push({ utc: hi, from: prevOffset, to: offset });
    }
    prev = at;
    prevOffset = offset;
  }
  return out;
}

/** A VTIMEZONE for an IANA zone, with yearly rules from `year` on. */
export function vtimezoneLines(tz: string, year: number): string[] {
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`, `X-LIC-LOCATION:${tz}`];
  const changes = transitions(tz, year);
  if (changes.length === 0) {
    const offset = formatOffset(
      offsetMinutes(zoneFor(tz), Date.UTC(year, 0, 1)),
    );
    lines.push(
      "BEGIN:STANDARD",
      "DTSTART:19700101T000000",
      `TZOFFSETFROM:${offset}`,
      `TZOFFSETTO:${offset}`,
      "END:STANDARD",
    );
  }
  for (const t of changes) {
    const kind = t.to > t.from ? "DAYLIGHT" : "STANDARD";
    // DTSTART is on the clock as it reads before the change
    const wall = t.utc + t.from * 60_000;
    const d = new Date(wall);
    const day = d.getUTCDate();
    const dim = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const nth = day + 7 > dim ? -1 : Math.ceil(day / 7);
    lines.push(
      `BEGIN:${kind}`,
      `DTSTART:${formatDateTime(wall)}`,
      `RRULE:FREQ=YEARLY;BYMONTH=${d.getUTCMonth() + 1};BYDAY=${nth}${WEEKDAYS[d.getUTCDay()]}`,
      `TZOFFSETFROM:${formatOffset(t.from)}`,
      `TZOFFSETTO:${formatOffset(t.to)}`,
      `END:${kind}`,
    );
  }
  lines.push("END:VTIMEZONE");
  return lines;
}

function eventLines(event: CalendarEvent, now: number): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${formatDateTime(now)}Z`,
    dateProp("DTSTART", event.start, event),
    dateProp("DTEND", event.end, event),
  ];
  if (event.recurrenceId !== undefined)
    lines.push(dateProp("RECURRENCE-ID", event.recurrenceId, event));
  lines.push(`SUMMARY:${escapeText(event.title)}`);
  if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
  if (event.notes) lines.push(`DESCRIPTION:${escapeText(event.notes)}`);
  if (event.rrule) lines.push(`RRULE:${event.rrule}`);
  if (event.rdates?.length)
    lines.push(dateListProp("RDATE", event.rdates, event));
  if (event.exdates?.length)
    lines.push(dateListProp("EXDATE", event.exdates, event));
  lines.push(
    `CREATED:${formatDateTime(event.createdAt)}Z`,
    `LAST-MODIFIED:${formatDateTime(event.updatedAt)}Z`,
    "END:VEVENT",
  );
  return lines;
}

/** Writes events as an .ics file (CRLF line ends, folded lines). */
export function serializeIcs(
  events: CalendarEvent[],
  options: { name?: string; now?: number } = {},
): string {
  const now = options.now ?? Date.now();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Desk//Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  if (options.name) lines.push(`X-WR-CALNAME:${escapeText(options.name)}`);
  // One VTIMEZONE per zone, with rules from the earliest event in it
  const firstYear = new Map<string, number>();
  for (const e of events) {
    if (e.allDay || !e.tzid || e.tzid === "UTC") continue;
    const year = new Date(e.start).getUTCFullYear();
    firstYear.set(e.tzid, Math.min(year, firstYear.get(e.tzid) ?? year));
  }
  for (const [tz, year] of firstYear) lines.push(...vtimezoneLines(tz, year));
  for (const e of events) lines.push(...eventLines(e, now));
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** A file name for an export: "Team offsite.ics". */
export function icsFileName(title: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "Calendar"}.ics`;
}
