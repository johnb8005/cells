import { describe, expect, test } from "bun:test";
import {
  foldLine,
  icsFileName,
  parseComponents,
  parseDuration,
  parseIcs,
  parseLine,
  serializeIcs,
} from "../ics";
import { occurrencesBetween, type CalendarEvent } from "../events";
import { describeRRule, expandWall, parseRRule } from "../recurrence";
import { DAY, zoneFor } from "../zones";

const crlf = (s: string) =>
  s
    .trim()
    .split("\n")
    .map((l) => l.replace(/^ {4}/, ""))
    .join("\r\n");

// What Google Calendar exports (trimmed)
const GOOGLE = crlf(`
    BEGIN:VCALENDAR
    PRODID:-//Google Inc//Google Calendar 70.9054//EN
    VERSION:2.0
    CALSCALE:GREGORIAN
    METHOD:PUBLISH
    X-WR-CALNAME:Work
    X-WR-TIMEZONE:Europe/Zurich
    BEGIN:VTIMEZONE
    TZID:Europe/Zurich
    X-LIC-LOCATION:Europe/Zurich
    BEGIN:DAYLIGHT
    TZOFFSETFROM:+0100
    TZOFFSETTO:+0200
    TZNAME:CEST
    DTSTART:19700329T020000
    RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
    END:DAYLIGHT
    BEGIN:STANDARD
    TZOFFSETFROM:+0200
    TZOFFSETTO:+0100
    TZNAME:CET
    DTSTART:19701025T030000
    RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
    END:STANDARD
    END:VTIMEZONE
    BEGIN:VEVENT
    DTSTART;TZID=Europe/Zurich:20261005T090000
    DTEND;TZID=Europe/Zurich:20261005T093000
    RRULE:FREQ=WEEKLY;BYDAY=MO,WE
    EXDATE;TZID=Europe/Zurich:20261007T090000
    DTSTAMP:20261120T101010Z
    UID:standup@google.com
    CREATED:20260901T080000Z
    DESCRIPTION:Daily sync<br>Bring <b>updates</b>
    LAST-MODIFIED:20261001T080000Z
    LOCATION:Room 4\\, Floor 2
    SEQUENCE:0
    STATUS:CONFIRMED
    SUMMARY:Stand-up
    TRANSP:OPAQUE
    BEGIN:VALARM
    ACTION:DISPLAY
    DESCRIPTION:This is an event reminder
    TRIGGER:-P0DT0H10M0S
    END:VALARM
    END:VEVENT
    BEGIN:VEVENT
    DTSTART;TZID=Europe/Zurich:20261014T100000
    DTEND;TZID=Europe/Zurich:20261014T110000
    DTSTAMP:20261120T101010Z
    UID:standup@google.com
    RECURRENCE-ID;TZID=Europe/Zurich:20261012T090000
    SUMMARY:Stand-up (moved)
    END:VEVENT
    BEGIN:VEVENT
    DTSTART;VALUE=DATE:20261224
    DTEND;VALUE=DATE:20261227
    DTSTAMP:20261120T101010Z
    UID:holiday@google.com
    SUMMARY:Christmas break
    END:VEVENT
    END:VCALENDAR
`);

// What Outlook writes: Windows zone names and its own VTIMEZONE
const OUTLOOK = crlf(`
    BEGIN:VCALENDAR
    PRODID:-//Microsoft Corporation//Outlook 16.0 MIMEDIR//EN
    VERSION:2.0
    METHOD:REQUEST
    BEGIN:VTIMEZONE
    TZID:Eastern Standard Time
    BEGIN:STANDARD
    DTSTART:16011104T020000
    RRULE:FREQ=YEARLY;BYDAY=1SU;BYMONTH=11
    TZOFFSETFROM:-0400
    TZOFFSETTO:-0500
    END:STANDARD
    BEGIN:DAYLIGHT
    DTSTART:16010311T020000
    RRULE:FREQ=YEARLY;BYDAY=2SU;BYMONTH=3
    TZOFFSETFROM:-0500
    TZOFFSETTO:-0400
    END:DAYLIGHT
    END:VTIMEZONE
    BEGIN:VEVENT
    CLASS:PUBLIC
    DESCRIPTION:Quarterly review.\\nAgenda to follow.\\n
    DTEND;TZID="Eastern Standard Time":20261203T113000
    DTSTART;TZID="Eastern Standard Time":20261203T100000
    LOCATION:Teams
    RRULE:FREQ=MONTHLY;COUNT=4;BYDAY=1TH
    SUMMARY;LANGUAGE=en-us:Board review
    UID:040000008200E00074C5B7101A82E00800000000
    END:VEVENT
    END:VCALENDAR
`);

// Apple Calendar: a custom zone name with only its VTIMEZONE to go by
const APPLE = crlf(`
    BEGIN:VCALENDAR
    VERSION:2.0
    PRODID:-//Apple Inc.//macOS 15.1//EN
    BEGIN:VTIMEZONE
    TZID:My Office Time
    BEGIN:STANDARD
    DTSTART:19701025T030000
    RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
    TZOFFSETFROM:+0100
    TZOFFSETTO:+0000
    END:STANDARD
    BEGIN:DAYLIGHT
    DTSTART:19700329T010000
    RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
    TZOFFSETFROM:+0000
    TZOFFSETTO:+0100
    END:DAYLIGHT
    END:VTIMEZONE
    BEGIN:VEVENT
    UID:dentist-1
    DTSTART;TZID=My Office Time:20260701T143000
    DURATION:PT45M
    SUMMARY:Dentist
    END:VEVENT
    BEGIN:VEVENT
    UID:birthday-1
    DTSTART;VALUE=DATE:19920229
    RRULE:FREQ=YEARLY
    SUMMARY:Leap day birthday
    END:VEVENT
    END:VCALENDAR
`);

function withIds(
  events: ReturnType<typeof parseIcs>["events"],
): CalendarEvent[] {
  return events.map((e, i) => ({
    ...e,
    id: `e${i}`,
    createdAt: e.createdAt ?? 0,
    updatedAt: e.updatedAt ?? 0,
  }));
}

describe("content lines", () => {
  test("parameters, quoted values and colons in the value", () => {
    expect(
      parseLine('DTSTART;TZID="Eastern Standard Time":20261203T100000'),
    ).toEqual({
      name: "DTSTART",
      params: { TZID: "Eastern Standard Time" },
      value: "20261203T100000",
    });
    expect(parseLine("URL:https://example.com/a?b=c")!.value).toBe(
      "https://example.com/a?b=c",
    );
  });

  test("folded lines are joined and nested components kept apart", () => {
    const [cal] = parseComponents(
      "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:A long\r\n  title\r\nBEGIN:VALARM\r\nDESCRIPTION:alarm\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR",
    );
    const ev = cal!.children[0]!;
    expect(ev.props.find((p) => p.name === "SUMMARY")!.value).toBe(
      "A long title",
    );
    expect(ev.props.some((p) => p.name === "DESCRIPTION")).toBe(false);
    expect(ev.children[0]!.name).toBe("VALARM");
  });

  test("long lines fold at 75 octets without splitting characters", () => {
    const line = `SUMMARY:${"é".repeat(60)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n"))
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });

  test("durations", () => {
    expect(parseDuration("PT1H30M")).toBe(90 * 60_000);
    expect(parseDuration("P1W")).toBe(7 * DAY);
    expect(parseDuration("-P0DT0H10M0S")).toBe(-10 * 60_000);
    expect(parseDuration("nonsense")).toBeNull();
  });
});

describe("Google Calendar export", () => {
  const cal = parseIcs(GOOGLE);

  test("reads the calendar name and every event", () => {
    expect(cal.name).toBe("Work");
    expect(cal.events.map((e) => e.title)).toEqual([
      "Stand-up",
      "Stand-up (moved)",
      "Christmas break",
    ]);
  });

  test("zoned times, escaped text and HTML notes", () => {
    const standup = cal.events[0]!;
    expect(standup.start).toBe(Date.UTC(2026, 9, 5, 7, 0)); // 09:00 CEST
    expect(standup.end - standup.start).toBe(30 * 60_000);
    expect(standup.tzid).toBe("Europe/Zurich");
    expect(standup.location).toBe("Room 4, Floor 2");
    expect(standup.notes).toBe("Daily sync\nBring updates");
    expect(standup.rrule).toBe("FREQ=WEEKLY;BYDAY=MO,WE");
  });

  test("all-day events keep their dates, end exclusive", () => {
    const holiday = cal.events[2]!;
    expect(holiday.allDay).toBe(true);
    expect(holiday.start).toBe(Date.UTC(2026, 11, 24));
    expect(holiday.end).toBe(Date.UTC(2026, 11, 27));
  });

  test("the series repeats on the wall clock across the DST change", () => {
    const events = withIds(cal.events);
    const occ = occurrencesBetween(
      events,
      Date.UTC(2026, 9, 1),
      Date.UTC(2026, 10, 1),
    ).filter((o) => o.event.uid === "standup@google.com");
    const zurich = zoneFor("Europe/Zurich");
    const clock = occ.map((o) =>
      new Date(zurich.toWall(o.start)).toISOString().slice(0, 16),
    );
    expect(clock).toEqual([
      "2026-10-05T09:00",
      // 7 Oct is excluded (EXDATE); 12 Oct moved to the 14th at 10:00
      "2026-10-14T09:00",
      "2026-10-14T10:00",
      "2026-10-19T09:00",
      "2026-10-21T09:00",
      "2026-10-26T09:00", // after clocks go back on the 25th
      "2026-10-28T09:00",
    ]);
    expect(occ.find((o) => o.event.recurrenceId)!.event.title).toBe(
      "Stand-up (moved)",
    );
  });
});

describe("Outlook invitation", () => {
  const [review] = parseIcs(OUTLOOK).events;

  test("Windows zone names map to the real zone", () => {
    expect(review!.tzid).toBe("America/New_York");
    expect(review!.start).toBe(Date.UTC(2026, 11, 3, 15, 0)); // 10:00 EST
    expect(review!.title).toBe("Board review");
    expect(review!.notes).toBe("Quarterly review.\nAgenda to follow.\n");
  });

  test("the first Thursday of the month, four times", () => {
    const events = withIds([review!]);
    const occ = occurrencesBetween(
      events,
      Date.UTC(2026, 10, 1),
      Date.UTC(2027, 11, 1),
    );
    const ny = zoneFor("America/New_York");
    expect(
      occ.map((o) => new Date(ny.toWall(o.start)).toISOString().slice(0, 16)),
    ).toEqual([
      "2026-12-03T10:00",
      "2027-01-07T10:00",
      "2027-02-04T10:00",
      "2027-03-04T10:00",
    ]);
  });
});

describe("Apple Calendar", () => {
  const cal = parseIcs(APPLE);

  test("a zone known only by its VTIMEZONE", () => {
    const dentist = cal.events[0]!;
    // 14:30 in summer time (+0100) is 13:30 UTC
    expect(dentist.start).toBe(Date.UTC(2026, 6, 1, 13, 30));
    expect(dentist.end - dentist.start).toBe(45 * 60_000);
    expect(dentist.tzid).toBeUndefined();
  });

  test("a yearly all-day event on 29 February only shows in leap years", () => {
    const events = withIds([cal.events[1]!]);
    const occ = occurrencesBetween(
      events,
      Date.UTC(2026, 0, 1),
      Date.UTC(2032, 11, 31),
    );
    expect(
      occ.map((o) => new Date(o.start).toISOString().slice(0, 10)),
    ).toEqual(["2028-02-29", "2032-02-29"]);
  });
});

describe("cancelled occurrences", () => {
  test("come off the series", () => {
    const text = crlf(`
    BEGIN:VCALENDAR
    BEGIN:VEVENT
    UID:x
    DTSTART:20261102T120000Z
    DTEND:20261102T130000Z
    RRULE:FREQ=DAILY;COUNT=3
    SUMMARY:Lunch
    END:VEVENT
    BEGIN:VEVENT
    UID:x
    RECURRENCE-ID:20261103T120000Z
    DTSTART:20261103T120000Z
    STATUS:CANCELLED
    END:VEVENT
    END:VCALENDAR`);
    const cal = parseIcs(text);
    expect(cal.events).toHaveLength(1);
    expect(cal.events[0]!.exdates).toEqual([Date.UTC(2026, 10, 3, 12)]);
  });
});

describe("recurrence rules", () => {
  const days = (rrule: string, start: string, n = 6) => {
    const rule = parseRRule(rrule)!;
    const out: string[] = [];
    for (const w of expandWall(
      rule,
      Date.parse(`${start}Z`),
      null,
      Date.UTC(2040, 0, 1),
    )) {
      out.push(new Date(w).toISOString().slice(0, 10));
      if (out.length >= n) break;
    }
    return out;
  };

  test("every other week on Tuesday and Thursday", () => {
    expect(
      days("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH", "2026-11-03T09:00:00", 4),
    ).toEqual(["2026-11-03", "2026-11-05", "2026-11-17", "2026-11-19"]);
  });

  test("the last weekday of the month (BYSETPOS)", () => {
    expect(
      days(
        "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
        "2026-11-30T09:00:00",
        3,
      ),
    ).toEqual(["2026-11-30", "2026-12-31", "2027-01-29"]);
  });

  test("the 31st skips shorter months", () => {
    expect(days("FREQ=MONTHLY", "2026-10-31T09:00:00", 3)).toEqual([
      "2026-10-31",
      "2026-12-31",
      "2027-01-31",
    ]);
  });

  test("Thanksgiving: the fourth Thursday of November", () => {
    expect(
      days("FREQ=YEARLY;BYMONTH=11;BYDAY=4TH", "2026-11-26T00:00:00", 3),
    ).toEqual(["2026-11-26", "2027-11-25", "2028-11-23"]);
  });

  test("UNTIL is inclusive", () => {
    const rule = parseRRule("FREQ=DAILY;UNTIL=20261105")!;
    const out = [
      ...expandWall(
        rule,
        Date.UTC(2026, 10, 3),
        Date.UTC(2026, 10, 5),
        Date.UTC(2030, 0, 1),
      ),
    ];
    expect(out).toHaveLength(3);
  });

  test("described in words for the editor", () => {
    expect(describeRRule(parseRRule("FREQ=WEEKLY;BYDAY=MO,WE")!)).toBe(
      "Every week on Monday and Wednesday",
    );
    expect(describeRRule(parseRRule("FREQ=MONTHLY;COUNT=4;BYDAY=1TH")!)).toBe(
      "Every month on the first Thursday, 4 times",
    );
    expect(describeRRule(parseRRule("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR")!)).toBe(
      "Every week on weekdays",
    );
  });
});

describe("export", () => {
  const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
    id: "1",
    uid: "1@desk",
    title: "Planning; Q1, roadmap",
    allDay: false,
    start: Date.UTC(2026, 0, 12, 8),
    end: Date.UTC(2026, 0, 12, 9),
    tzid: "Europe/Paris",
    location: "",
    notes: "line one\nline two",
    createdAt: Date.UTC(2026, 0, 1),
    updatedAt: Date.UTC(2026, 0, 2),
    ...over,
  });

  test("writes a VCALENDAR with a VTIMEZONE and escaped text", () => {
    const text = serializeIcs([event({ rrule: "FREQ=WEEKLY" })], {
      name: "Desk",
      now: Date.UTC(2026, 0, 3),
    });
    expect(text.endsWith("\r\n")).toBe(true);
    expect(text).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Paris");
    expect(text).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(text).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU");
    expect(text).toContain("DTSTART;TZID=Europe/Paris:20260112T090000");
    expect(text).toContain("SUMMARY:Planning\\; Q1\\, roadmap");
    expect(text).toContain("DESCRIPTION:line one\\nline two");
    expect(text).toContain("X-WR-CALNAME:Desk");
  });

  test("round trips through the parser", () => {
    const original = [
      event({
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        exdates: [Date.UTC(2026, 0, 19, 8)],
      }),
      event({
        id: "2",
        uid: "2@desk",
        title: "Holiday",
        allDay: true,
        tzid: undefined,
        start: Date.UTC(2026, 6, 1),
        end: Date.UTC(2026, 6, 15),
        location: "Lisbon",
        notes: "",
      }),
      event({ id: "3", uid: "3@desk", tzid: undefined, title: "UTC call" }),
    ];
    const back = parseIcs(serializeIcs(original)).events;
    expect(back).toHaveLength(3);
    for (const [i, e] of back.entries()) {
      const o = original[i]!;
      expect(e.uid).toBe(o.uid);
      expect(e.title).toBe(o.title);
      expect(e.start).toBe(o.start);
      expect(e.end).toBe(o.end);
      expect(e.allDay).toBe(o.allDay);
      expect(e.location).toBe(o.location);
      expect(e.notes).toBe(o.notes);
      expect(e.rrule).toBe(o.rrule);
      expect(e.exdates).toEqual(o.exdates);
    }
  });

  test("file names", () => {
    expect(icsFileName("Team: offsite?")).toBe("Team offsite.ics");
    expect(icsFileName("  ")).toBe("Calendar.ics");
  });
});
