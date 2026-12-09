// Date and time support. Dates are stored like Excel and IronCalc store them:
// as serial numbers (days since 1899-12-30, the fraction is the time of day),
// so date maths and functions like TODAY() or YEAR() work on plain numbers.
// Pure helpers only, so they stay unit-testable.

export type DateKind = "date" | "time" | "datetime";

export const DATE_FORMATS: readonly DateKind[] = ["date", "time", "datetime"];

export function isDateFormat(numberFormat?: string): numberFormat is DateKind {
  return (
    numberFormat === "date" ||
    numberFormat === "time" ||
    numberFormat === "datetime"
  );
}

const MS_PER_DAY = 86_400_000;
// Excel's epoch: serial 1 is 1900-01-01, and the 1900 leap-year bug makes
// 1899-12-30 the zero point for every date after February 1900
const EPOCH_MS = Date.UTC(1899, 11, 30);

export function toSerial(
  year: number,
  month: number,
  day: number,
  hours = 0,
  minutes = 0,
  seconds = 0,
): number {
  const ms = Date.UTC(year, month - 1, day, hours, minutes, seconds);
  return (ms - EPOCH_MS) / MS_PER_DAY;
}

export function fromSerial(serial: number): Date {
  // Round to the nearest second to absorb floating point noise
  const ms = Math.round((serial * MS_PER_DAY) / 1000) * 1000;
  return new Date(EPOCH_MS + ms);
}

type DateOrder = "MDY" | "DMY" | "YMD";

const orderCache = new Map<string, DateOrder>();

// Which way round the locale writes numeric dates (10/29 vs 29/10)
export function localeDateOrder(locale: string): DateOrder {
  const cached = orderCache.get(locale);
  if (cached) return cached;
  let order: DateOrder = "MDY";
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: "UTC",
    }).formatToParts(new Date(Date.UTC(2001, 10, 22)));
    const seq = parts
      .filter(
        (p) => p.type === "year" || p.type === "month" || p.type === "day",
      )
      .map((p) => p.type[0].toUpperCase())
      .join("");
    if (seq === "DMY" || seq === "YMD" || seq === "MDY") order = seq;
  } catch {
    // Unknown locale: keep the default
  }
  orderCache.set(locale, order);
  return order;
}

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

function monthFromName(name: string): number | null {
  const key = name.toLowerCase().slice(0, 3);
  const index = MONTHS.indexOf(key);
  return index === -1 ? null : index + 1;
}

function expandYear(year: number, digits: number): number {
  if (digits > 2) return year;
  // Two-digit years: 00-29 are 2000s, 30-99 are 1900s (Excel's rule)
  return year < 30 ? 2000 + year : 1900 + year;
}

function isValidDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || year < 1900 || year > 9999) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

interface TimeParts {
  hours: number;
  minutes: number;
  seconds: number;
}

const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i;

function parseTime(text: string): TimeParts | null {
  const m = TIME_RE.exec(text.trim());
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = m[3] ? Number(m[3]) : 0;
  const meridiem = m[4]?.toLowerCase().replace(/\./g, "");
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === "pm" && hours !== 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
  }
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return { hours, minutes, seconds };
}

interface DayParts {
  year: number;
  month: number;
  day: number;
}

function parseDay(text: string, locale: string): DayParts | null {
  const t = text.trim();

  // ISO-style: 2026-10-29, 2026/10/29, 2026.10.29
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  }

  // Numeric in the locale's order: 10/29/2026, 29/10/2026, 29.10.26
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = expandYear(Number(m[3]), m[3].length);
    return localeDateOrder(locale) === "MDY"
      ? { year, month: a, day: b }
      : { year, month: b, day: a };
  }

  // Month names (English): "Oct 29, 2026", "October 29 2026"
  m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(t);
  if (m) {
    const month = monthFromName(m[1]);
    if (month) return { year: Number(m[3]), month, day: Number(m[2]) };
  }

  // "29 Oct 2026", "29-Oct-2026"
  m = /^(\d{1,2})[\s-]+([a-z]{3,9})\.?[\s-]+(\d{2}|\d{4})$/i.exec(t);
  if (m) {
    const month = monthFromName(m[2]);
    if (month) {
      return {
        year: expandYear(Number(m[3]), m[3].length),
        month,
        day: Number(m[1]),
      };
    }
  }

  return null;
}

export interface ParsedDate {
  serial: number;
  kind: DateKind;
}

/**
 * Recognise a typed date, time or date-time, the way spreadsheets do when you
 * type "10/29/2026", "29.10.2026", "2026-10-29 14:30" or "2:30 PM".
 * Numeric dates follow the locale's day/month order.
 */
export function parseDateInput(
  text: string,
  locale: string,
): ParsedDate | null {
  const t = text.trim();
  if (t === "" || t.length > 40 || /^[-+]?\d+(\.\d+)?$/.test(t)) return null;

  const time = parseTime(t);
  if (time) {
    return {
      serial: (time.hours * 3600 + time.minutes * 60 + time.seconds) / 86_400,
      kind: "time",
    };
  }

  // Date with an optional time after a space or ISO "T"
  const split =
    /^(.*?\d)(?:,?[T\s]+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?))?$/i.exec(
      t,
    );
  if (!split) return null;
  const day = parseDay(split[1], locale);
  if (!day || !isValidDate(day.year, day.month, day.day)) return null;

  if (split[2]) {
    const tp = parseTime(split[2]);
    if (!tp) return null;
    return {
      serial: toSerial(
        day.year,
        day.month,
        day.day,
        tp.hours,
        tp.minutes,
        tp.seconds,
      ),
      kind: "datetime",
    };
  }
  return { serial: toSerial(day.year, day.month, day.day), kind: "date" };
}

const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
};
const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
};

/** Display a serial number as a date, time or date-time in the locale. */
export function formatSerial(
  serial: number,
  kind: DateKind,
  locale: string,
): string {
  if (!Number.isFinite(serial)) return String(serial);
  const date = fromSerial(serial);
  const options =
    kind === "date"
      ? DATE_OPTIONS
      : kind === "time"
        ? TIME_OPTIONS
        : { ...DATE_OPTIONS, ...TIME_OPTIONS };
  try {
    return new Intl.DateTimeFormat(locale, {
      ...options,
      timeZone: "UTC",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      ...options,
      timeZone: "UTC",
    }).format(date);
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The text shown when editing a date cell. Uses the locale's day/month order
 * with plain separators and a 24-hour clock, so parseDateInput reads it back
 * exactly in every locale.
 */
export function editableSerial(
  serial: number,
  kind: DateKind,
  locale: string,
): string {
  const d = fromSerial(serial);
  const y = d.getUTCFullYear();
  const mo = pad(d.getUTCMonth() + 1);
  const da = pad(d.getUTCDate());
  const order = localeDateOrder(locale);
  const datePart =
    order === "YMD"
      ? `${y}-${mo}-${da}`
      : order === "DMY"
        ? `${da}/${mo}/${y}`
        : `${mo}/${da}/${y}`;
  const secs = d.getUTCSeconds();
  const timePart = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${secs ? `:${pad(secs)}` : ""}`;
  if (kind === "date") return datePart;
  if (kind === "time") return timePart;
  return `${datePart} ${timePart}`;
}

// Excel number format codes, for XLSX import/export
const EXCEL_FORMATS: Record<DateKind, string> = {
  date: "yyyy-mm-dd",
  time: "hh:mm",
  datetime: "yyyy-mm-dd hh:mm",
};

export function excelFormatFor(kind: DateKind): string {
  return EXCEL_FORMATS[kind];
}

/** Classify an Excel number format code ("m/d/yyyy", "h:mm AM/PM"...). */
export function dateKindFromExcelFormat(
  code: string | undefined,
): DateKind | null {
  if (!code) return null;
  // Drop quoted literals, escapes and [colour]/[locale] sections
  const stripped = code
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    // [h]:mm is elapsed time; [Red], [$-409] say nothing about dates
    .replace(/\[(h+|m+|s+)\]/gi, "$1")
    .replace(/\[[^\]]*\]/g, "")
    .toLowerCase();
  const hasMeridiem = /am\/pm|a\/p/.test(stripped);
  const body = stripped.replace(/am\/pm|a\/p/g, "");
  // "m" means minutes next to h or s, months otherwise
  const hasDate = /[dy]/.test(body) || /(^|[^h:m])m+(?![m:s])/.test(body);
  const hasTime = /[hs]/.test(body) || hasMeridiem;
  if (hasDate && hasTime) return "datetime";
  if (hasDate) return "date";
  if (hasTime) return "time";
  return null;
}

/**
 * The date kind of a number format: a Cells date format, or a date/time
 * code kept from an Excel file ("excel:dd/mm/yyyy").
 */
export function dateKindOf(numberFormat?: string): DateKind | null {
  if (isDateFormat(numberFormat)) return numberFormat;
  if (numberFormat?.startsWith("excel:")) {
    return dateKindFromExcelFormat(numberFormat.slice("excel:".length));
  }
  return null;
}

// Codes that mean "the locale's short date/time": Excel's built-in formats
// 14 and 22 (which follow the reader's regional settings) and the codes
// Cells writes itself. Anything else is kept as the file wrote it.
const LOCALE_CODES = new Set([
  "mm-dd-yy",
  "m/d/yy",
  "m/d/yyyy",
  "m/d/yy h:mm",
  "yyyy-mm-dd",
  "yyyy-mm-dd hh:mm",
]);

/** Whether an Excel date code just means the locale's own date or time. */
export function isLocaleDateCode(code: string): boolean {
  return LOCALE_CODES.has(
    code
      .replace(/\[\$-[^\]]*\]/g, "")
      .trim()
      .toLowerCase(),
  );
}

/**
 * Serial number for a JS Date read from an XLSX file. ExcelJS hands back the
 * sheet's wall-clock time as a UTC instant, so read the UTC fields.
 */
export function serialFromExcelDate(date: Date): number {
  return toSerial(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
  );
}
