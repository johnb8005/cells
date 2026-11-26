// The events on screen. The calendar itself lives in the vault as
// Calendar/Calendar.ics (see vault.ts); this device keeps a copy in
// localStorage, like Letter and Cells do, so it opens fast and offline
// changes survive a reload until they reach the vault.
import type { CalendarEvent } from "./events";
import type { ImportedEvent } from "./ics";
import { parseRRule, formatRRule } from "./recurrence";
import { DAY, deviceTimeZone } from "./zones";

export const STORAGE_KEY = "desk-calendar";

/** "user" for edits and imports, "load" when the vault copy was read in. */
export type ChangeSource = "user" | "load";
type Listener = (source: ChangeSource) => void;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `ev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** The fields the editor sets. */
export type EventDraft = Pick<
  CalendarEvent,
  "title" | "allDay" | "start" | "end" | "location" | "notes"
> & { rrule?: string; tzid?: string };

export interface ImportResult {
  added: number;
  updated: number;
}

/** Same event in a file and the store: same UID and occurrence. */
function sameEvent(
  a: Pick<CalendarEvent, "uid" | "recurrenceId">,
  b: Pick<CalendarEvent, "uid" | "recurrenceId">,
): boolean {
  return a.uid === b.uid && a.recurrenceId === b.recurrenceId;
}

export class CalendarStore {
  private events: CalendarEvent[];
  private listeners = new Set<Listener>();
  private version = 0;

  constructor(
    private storage: Storage | undefined = typeof localStorage !== "undefined"
      ? localStorage
      : undefined,
  ) {
    this.events = this.load();
  }

  private load(): CalendarEvent[] {
    try {
      const stored = this.storage?.getItem(STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error("Failed to load calendar:", e);
      return [];
    }
  }

  private save(source: ChangeSource = "user"): void {
    this.events = [...this.events];
    this.version++;
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.events));
    } catch (e) {
      console.error("Failed to save calendar:", e);
    }
    this.listeners.forEach((listener) => listener(source));
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Every event; a new array after each change (for useSyncExternalStore). */
  list = (): CalendarEvent[] => this.events;

  getVersion(): number {
    return this.version;
  }

  get(id: string): CalendarEvent | undefined {
    return this.events.find((e) => e.id === id);
  }

  create(draft: EventDraft, now = Date.now()): CalendarEvent {
    const id = newId();
    const event: CalendarEvent = {
      id,
      uid: `${id}@desk`,
      ...normalise(draft),
      createdAt: now,
      updatedAt: now,
    };
    this.events.push(event);
    this.save();
    return event;
  }

  update(id: string, draft: EventDraft, now = Date.now()): void {
    const event = this.get(id);
    if (!event) return;
    const next = normalise(draft);
    // Moving a series moves the dates left out of it along with it
    const shift = next.start - event.start;
    if (shift && event.exdates?.length && next.rrule)
      next.exdates = event.exdates.map((d) => d + shift);
    Object.assign(event, next, { updatedAt: now });
    if (!next.rrule) {
      delete event.rrule;
      delete event.exdates;
      delete event.rdates;
    }
    if (!next.tzid) delete event.tzid;
    this.save();
  }

  /** Deletes an event; a series goes with its changed occurrences. */
  delete(id: string): void {
    const event = this.get(id);
    if (!event) return;
    this.events = this.events.filter(
      (e) =>
        e.id !== id &&
        !(
          event.recurrenceId === undefined &&
          e.uid === event.uid &&
          e.recurrenceId !== undefined
        ),
    );
    this.save();
  }

  /** Leaves one occurrence out of a series (EXDATE). */
  deleteOccurrence(id: string, start: number, now = Date.now()): void {
    const event = this.get(id);
    if (!event) return;
    if (event.recurrenceId !== undefined) {
      // A changed occurrence: drop it, and leave its slot out of the series
      const series = this.events.find(
        (e) => e.uid === event.uid && e.recurrenceId === undefined,
      );
      this.events = this.events.filter((e) => e.id !== id);
      if (series) {
        series.exdates = [...(series.exdates ?? []), event.recurrenceId];
        series.updatedAt = now;
      }
    } else {
      event.exdates = [...new Set([...(event.exdates ?? []), start])];
      event.updatedAt = now;
    }
    this.save();
  }

  /**
   * Adds the events of an .ics file. An event already here (same UID and
   * occurrence) is replaced by the file's copy, so importing a file twice
   * doesn't double it.
   */
  importEvents(imported: ImportedEvent[], now = Date.now()): ImportResult {
    const result: ImportResult = { added: 0, updated: 0 };
    for (const item of imported) {
      const existing = this.events.find((e) => sameEvent(e, item));
      if (existing) {
        const { id, createdAt } = existing;
        for (const key of Object.keys(existing))
          delete (existing as unknown as Record<string, unknown>)[key];
        Object.assign(existing, item, {
          id,
          createdAt: item.createdAt ?? createdAt,
          updatedAt: item.updatedAt ?? now,
        });
        result.updated++;
      } else {
        this.events.push({
          ...item,
          id: newId(),
          createdAt: item.createdAt ?? now,
          updatedAt: item.updatedAt ?? now,
        });
        result.added++;
      }
    }
    if (imported.length) this.save();
    return result;
  }

  /** Replaces every event with the vault's copy (not a change to save). */
  replaceAll(imported: ImportedEvent[], now = Date.now()): void {
    this.events = imported.map((item) => ({
      ...item,
      id: newId(),
      createdAt: item.createdAt ?? now,
      updatedAt: item.updatedAt ?? now,
    }));
    this.save("load");
  }

  /** The series an occurrence override belongs to, if any. */
  seriesOf(event: CalendarEvent): CalendarEvent | undefined {
    if (event.recurrenceId === undefined) return undefined;
    return this.events.find(
      (e) => e.uid === event.uid && e.recurrenceId === undefined,
    );
  }
}

function normalise(
  draft: EventDraft,
): Omit<CalendarEvent, "id" | "uid" | "createdAt" | "updatedAt"> {
  const out: Omit<CalendarEvent, "id" | "uid" | "createdAt" | "updatedAt"> = {
    title: draft.title,
    allDay: draft.allDay,
    start: draft.start,
    end: draft.allDay
      ? Math.max(draft.end, draft.start + DAY)
      : Math.max(draft.end, draft.start),
    location: draft.location,
    notes: draft.notes,
  };
  if (draft.rrule && parseRRule(draft.rrule)) out.rrule = draft.rrule;
  if (!draft.allDay) {
    const tz = draft.tzid ?? deviceTimeZone();
    if (tz) out.tzid = tz;
  }
  return out;
}

/** The simple repeat choices the editor offers. */
export type RepeatChoice = "none" | "daily" | "weekly" | "monthly" | "yearly";

export function repeatRule(choice: RepeatChoice): string | undefined {
  if (choice === "none") return undefined;
  return formatRRule({
    freq: choice.toUpperCase() as "DAILY",
    interval: 1,
    wkst: 1,
  });
}

/** The editor's choice for a rule, or "custom" for rules from a file. */
export function repeatChoice(
  rrule: string | undefined,
): RepeatChoice | "custom" {
  if (!rrule) return "none";
  const rule = parseRRule(rrule);
  if (!rule) return "none";
  const plain =
    rule.interval === 1 &&
    !rule.count &&
    !rule.until &&
    !rule.byDay &&
    !rule.byMonthDay &&
    !rule.byMonth &&
    !rule.bySetPos;
  return plain ? (rule.freq.toLowerCase() as RepeatChoice) : "custom";
}

export const calendarStore = new CalendarStore();
