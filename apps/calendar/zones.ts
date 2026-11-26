// Time zones for calendar times. Repeating events repeat on the wall clock
// of their zone (9:00 every Monday stays 9:00 across a DST change), so the
// recurrence code works in "wall" milliseconds: a number whose UTC fields
// are the clock on the wall in that zone. A Zone turns those into real
// instants and back.

/** Milliseconds whose UTC fields read as a wall clock in some zone. */
export type Wall = number;

export interface Zone {
  /** The IANA name when there is one ("Europe/Paris"); undefined for local. */
  readonly id?: string;
  toWall(utc: number): Wall;
  toUtc(wall: Wall): number;
}

export const DAY = 86_400_000;

/** The zone this device is in. */
export const localZone: Zone = {
  toWall(utc) {
    const d = new Date(utc);
    return Date.UTC(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      d.getHours(),
      d.getMinutes(),
      d.getSeconds(),
    );
  },
  toUtc(wall) {
    const w = new Date(wall);
    return new Date(
      w.getUTCFullYear(),
      w.getUTCMonth(),
      w.getUTCDate(),
      w.getUTCHours(),
      w.getUTCMinutes(),
      w.getUTCSeconds(),
    ).getTime();
  },
};

export const utcZone: Zone = {
  id: "UTC",
  toWall: (utc) => utc,
  toUtc: (wall) => wall,
};

/** The device's own IANA zone name, for events made here. */
export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat | null {
  let f = formatters.get(tz);
  if (f) return f;
  try {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    return null;
  }
  formatters.set(tz, f);
  return f;
}

/** True when the runtime knows this IANA zone name. */
export function isIanaZone(tz: string): boolean {
  return formatterFor(tz) !== null;
}

function ianaZone(tz: string, f: Intl.DateTimeFormat): Zone {
  const toWall = (utc: number): Wall => {
    const parts: Record<string, number> = {};
    for (const p of f.formatToParts(new Date(utc)))
      if (p.type !== "literal") parts[p.type] = Number(p.value);
    return Date.UTC(
      parts.year!,
      parts.month! - 1,
      parts.day!,
      parts.hour! % 24,
      parts.minute!,
      parts.second!,
    );
  };
  return {
    id: tz,
    toWall,
    toUtc(wall) {
      // Guess with the offset at the wall time, then correct once for a DST
      // change between the guess and the answer.
      const offset1 = toWall(wall) - wall;
      let utc = wall - offset1;
      const offset2 = toWall(utc) - utc;
      if (offset2 !== offset1) utc = wall - offset2;
      return utc;
    },
  };
}

// Outlook and Exchange write Windows zone names ("W. Europe Standard Time").
// The common ones, from CLDR's windowsZones.xml.
const WINDOWS_ZONES: Record<string, string> = {
  "Dateline Standard Time": "Etc/GMT+12",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Alaskan Standard Time": "America/Anchorage",
  "Pacific Standard Time": "America/Los_Angeles",
  "Pacific Standard Time (Mexico)": "America/Tijuana",
  "US Mountain Standard Time": "America/Phoenix",
  "Mountain Standard Time": "America/Denver",
  "Central America Standard Time": "America/Guatemala",
  "Central Standard Time": "America/Chicago",
  "Central Standard Time (Mexico)": "America/Mexico_City",
  "Canada Central Standard Time": "America/Regina",
  "SA Pacific Standard Time": "America/Bogota",
  "Eastern Standard Time": "America/New_York",
  "US Eastern Standard Time": "America/Indianapolis",
  "Venezuela Standard Time": "America/Caracas",
  "Atlantic Standard Time": "America/Halifax",
  "SA Western Standard Time": "America/La_Paz",
  "Newfoundland Standard Time": "America/St_Johns",
  "E. South America Standard Time": "America/Sao_Paulo",
  "Argentina Standard Time": "America/Buenos_Aires",
  "Greenland Standard Time": "America/Godthab",
  UTC: "UTC",
  "Coordinated Universal Time": "UTC",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Romance Standard Time": "Europe/Paris",
  "Central European Standard Time": "Europe/Warsaw",
  "W. Central Africa Standard Time": "Africa/Lagos",
  "GTB Standard Time": "Europe/Bucharest",
  "E. Europe Standard Time": "Europe/Chisinau",
  "FLE Standard Time": "Europe/Kiev",
  "Israel Standard Time": "Asia/Jerusalem",
  "Egypt Standard Time": "Africa/Cairo",
  "South Africa Standard Time": "Africa/Johannesburg",
  "Turkey Standard Time": "Europe/Istanbul",
  "Russian Standard Time": "Europe/Moscow",
  "Arab Standard Time": "Asia/Riyadh",
  "E. Africa Standard Time": "Africa/Nairobi",
  "Iran Standard Time": "Asia/Tehran",
  "Arabian Standard Time": "Asia/Dubai",
  "Afghanistan Standard Time": "Asia/Kabul",
  "Pakistan Standard Time": "Asia/Karachi",
  "India Standard Time": "Asia/Calcutta",
  "Nepal Standard Time": "Asia/Katmandu",
  "Bangladesh Standard Time": "Asia/Dhaka",
  "Myanmar Standard Time": "Asia/Rangoon",
  "SE Asia Standard Time": "Asia/Bangkok",
  "China Standard Time": "Asia/Shanghai",
  "Singapore Standard Time": "Asia/Singapore",
  "Taipei Standard Time": "Asia/Taipei",
  "W. Australia Standard Time": "Australia/Perth",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "Cen. Australia Standard Time": "Australia/Adelaide",
  "AUS Central Standard Time": "Australia/Darwin",
  "E. Australia Standard Time": "Australia/Brisbane",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "Tasmania Standard Time": "Australia/Hobart",
  "New Zealand Standard Time": "Pacific/Auckland",
};

/**
 * The IANA name for a TZID as calendars write it: IANA already, a Windows
 * name, or one with a vendor prefix ("/mozilla.org/.../Europe/Paris").
 */
export function ianaNameFor(tzid: string): string | undefined {
  const name = tzid.trim().replace(/^"|"$/g, "");
  if (isIanaZone(name)) return name;
  const windows = WINDOWS_ZONES[name];
  if (windows && isIanaZone(windows)) return windows;
  // Vendor prefixes end in a real zone name
  const tail = name.match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/)?.[1];
  if (tail && isIanaZone(tail)) return tail;
  return undefined;
}

/** A Zone for an IANA name, or the device's zone when it isn't one. */
export function zoneFor(tz: string | undefined): Zone {
  if (!tz) return localZone;
  if (tz === "UTC" || tz === "Etc/UTC") return utcZone;
  const f = formatterFor(tz);
  return f ? ianaZone(tz, f) : localZone;
}

/** UTC offset in minutes of a zone at an instant (east is positive). */
export function offsetMinutes(zone: Zone, utc: number): number {
  return Math.round((zone.toWall(utc) - utc) / 60_000);
}
