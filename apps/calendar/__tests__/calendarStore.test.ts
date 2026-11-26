import { describe, expect, test } from "bun:test";
import {
  CalendarStore,
  repeatChoice,
  repeatRule,
  STORAGE_KEY,
} from "../calendarStore";
import { occurrencesBetween } from "../events";
import { parseIcs } from "../ics";
import { layoutDay, placeInLanes } from "../layout";
import { DAY, localZone } from "../zones";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const ICS = [
  "BEGIN:VCALENDAR",
  "BEGIN:VEVENT",
  "UID:a",
  "DTSTART:20261102T140000Z",
  "DTEND:20261102T150000Z",
  "RRULE:FREQ=DAILY;COUNT=5",
  "SUMMARY:Daily",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("CalendarStore", () => {
  test("saves events and loads them back", () => {
    const storage = memoryStorage();
    const store = new CalendarStore(storage);
    const e = store.create({
      title: "Call",
      allDay: false,
      start: Date.UTC(2026, 10, 2, 9),
      end: Date.UTC(2026, 10, 2, 10),
      location: "",
      notes: "",
      tzid: "UTC",
    });
    expect(e.uid).toEndWith("@desk");
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!)).toHaveLength(1);
    expect(new CalendarStore(storage).get(e.id)!.title).toBe("Call");
  });

  test("importing a file twice updates instead of doubling", () => {
    const store = new CalendarStore(memoryStorage());
    expect(store.importEvents(parseIcs(ICS).events)).toEqual({
      added: 1,
      updated: 0,
    });
    expect(
      store.importEvents(parseIcs(ICS.replace("Daily", "Daily sync")).events),
    ).toEqual({ added: 0, updated: 1 });
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0]!.title).toBe("Daily sync");
  });

  test("deleting one occurrence leaves the rest of the series", () => {
    const store = new CalendarStore(memoryStorage());
    store.importEvents(parseIcs(ICS).events);
    const [series] = store.list();
    store.deleteOccurrence(series!.id, Date.UTC(2026, 10, 3, 14));
    const occ = occurrencesBetween(
      store.list(),
      Date.UTC(2026, 9, 30),
      Date.UTC(2026, 10, 10),
    );
    expect(occ).toHaveLength(4);
    store.delete(series!.id);
    expect(store.list()).toHaveLength(0);
  });

  test("repeat choices", () => {
    expect(repeatRule("weekly")).toBe("FREQ=WEEKLY");
    expect(repeatRule("none")).toBeUndefined();
    expect(repeatChoice("FREQ=MONTHLY")).toBe("monthly");
    expect(repeatChoice("FREQ=WEEKLY;BYDAY=MO,WE")).toBe("custom");
  });
});

describe("layout", () => {
  const ev = (id: string, start: number, end: number, allDay = false) => ({
    id,
    uid: id,
    title: id,
    allDay,
    start,
    end,
    location: "",
    notes: "",
    createdAt: 0,
    updatedAt: 0,
  });
  const day = Date.UTC(2026, 10, 2);
  const at = (h: number, m = 0) => localZone.toUtc(day + (h * 60 + m) * 60_000);

  test("overlapping events share the slot side by side", () => {
    const events = [
      ev("a", at(9), at(10)),
      ev("b", at(9, 30), at(11)),
      ev("c", at(12), at(13)),
    ];
    const blocks = layoutDay(occurrencesBetween(events, day, day + DAY), day);
    const byId = Object.fromEntries(
      blocks.map((b) => [b.occurrence.event.id, b]),
    );
    expect([byId.a!.column, byId.a!.columns]).toEqual([0, 2]);
    expect([byId.b!.column, byId.b!.columns]).toEqual([1, 2]);
    expect([byId.c!.column, byId.c!.columns]).toEqual([0, 1]);
    expect(byId.a!.top).toBe(9 * 60);
  });

  test("bars across days stay in one lane", () => {
    const events = [
      ev("trip", day + DAY, day + 4 * DAY, true),
      ev("one", day + 2 * DAY, day + 3 * DAY, true),
    ];
    const placed = placeInLanes(
      occurrencesBetween(events, day, day + 7 * DAY),
      day,
      7,
    );
    const trip = placed.find((p) => p.occurrence.event.id === "trip")!;
    expect([trip.col, trip.span, trip.lane]).toEqual([1, 3, 0]);
    expect(placed.find((p) => p.occurrence.event.id === "one")!.lane).toBe(1);
  });
});
