// Excel date and time format codes ("dddd d mmmm yyyy", "dd/mm/yyyy",
// "ddd d mmm", "hh:mm", "h:mm AM/PM", "[h]:mm"…), shown the way Excel
// shows them. The day/month order, the names and the clock come from the
// code itself, not from the locale, so a file reads the same everywhere.

import { fromSerial } from "./dates";

type Token =
  | { literal: string }
  | { part: string } // y, m, d, h, M (minutes), s, ampm, elapsed…
  | { fraction: number }; // .0, .00 after seconds

/** Split a date section into date/time parts and the literal text between. */
function tokenize(section: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const lower = section.toLowerCase();
  while (i < section.length) {
    const ch = section[i]!;
    const lc = lower[i]!;
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      tokens.push({
        literal: section.slice(i + 1, end < 0 ? section.length : end),
      });
      i = end < 0 ? section.length : end + 1;
    } else if (ch === "\\") {
      tokens.push({ literal: section[i + 1] ?? "" });
      i += 2;
    } else if (ch === "_") {
      tokens.push({ literal: " " });
      i += 2;
    } else if (ch === "*") {
      i += 2;
    } else if (ch === "[") {
      const end = section.indexOf("]", i);
      const inner = section.slice(i + 1, end < 0 ? section.length : end);
      // [h], [mm], [ss]: elapsed time; [$-409], [Red]: not shown
      if (/^(h+|m+|s+)$/i.test(inner)) {
        tokens.push({ part: "[" + inner.toLowerCase() + "]" });
      }
      i = end < 0 ? section.length : end + 1;
    } else if (lower.startsWith("am/pm", i)) {
      tokens.push({ part: "AM/PM" });
      i += 5;
    } else if (lower.startsWith("a/p", i)) {
      tokens.push({ part: "A/P" });
      i += 3;
    } else if ("ymdhs".includes(lc)) {
      let j = i;
      while (j < section.length && lower[j] === lc) j++;
      tokens.push({ part: lc.repeat(j - i) });
      i = j;
    } else if (
      ch === "." &&
      tokens.length > 0 &&
      "part" in tokens[tokens.length - 1]! &&
      /s/.test((tokens[tokens.length - 1] as { part: string }).part) &&
      section[i + 1] === "0"
    ) {
      let j = i + 1;
      while (section[j] === "0") j++;
      tokens.push({ fraction: j - i - 1 });
      i = j;
    } else {
      tokens.push({ literal: ch });
      i++;
    }
  }
  // "m" is minutes right after an hour or right before a second
  const parts = tokens
    .map((t, index) => ({ t, index }))
    .filter(({ t }) => "part" in t);
  parts.forEach(({ t }, k) => {
    const part = (t as { part: string }).part;
    if (part[0] !== "m" || part.length > 2) return;
    const prev = (parts[k - 1]?.t as { part?: string } | undefined)?.part;
    const next = (parts[k + 1]?.t as { part?: string } | undefined)?.part;
    if (/^\[?h/.test(prev ?? "") || /^\[?s/.test(next ?? "")) {
      (t as { part: string }).part = "M".repeat(part.length);
    }
  });
  return tokens;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

function name(
  date: Date,
  locale: string,
  options: Intl.DateTimeFormatOptions,
): string {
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

/** A serial number as an Excel date/time section shows it. */
export function formatExcelDate(
  serial: number,
  section: string,
  locale = "en-US",
): string {
  if (!Number.isFinite(serial) || serial < 0) return "#".repeat(8);
  const tokens = tokenize(section);
  const hasMeridiem = tokens.some(
    (t) => "part" in t && (t.part === "AM/PM" || t.part === "A/P"),
  );
  const date = fromSerial(serial);
  const ms = Math.round(serial * 86_400_000);
  const hours = date.getUTCHours();
  const out = tokens.map((t) => {
    if ("literal" in t) return t.literal;
    if ("fraction" in t) {
      const frac = (ms % 1000) / 1000;
      return frac.toFixed(t.fraction).slice(1);
    }
    const p = t.part;
    switch (p) {
      case "yy":
      case "y":
        return pad(date.getUTCFullYear() % 100);
      case "yyy":
      case "yyyy":
        return String(date.getUTCFullYear());
      case "m":
        return String(date.getUTCMonth() + 1);
      case "mm":
        return pad(date.getUTCMonth() + 1);
      case "mmm":
        return name(date, locale, { month: "short" });
      case "mmmmm":
        return name(date, locale, { month: "long" }).charAt(0);
      case "d":
        return String(date.getUTCDate());
      case "dd":
        return pad(date.getUTCDate());
      case "ddd":
        return name(date, locale, { weekday: "short" });
      case "h":
      case "hh": {
        const h = hasMeridiem ? hours % 12 || 12 : hours;
        return p === "hh" ? pad(h) : String(h);
      }
      case "M":
        return String(date.getUTCMinutes());
      case "MM":
        return pad(date.getUTCMinutes());
      case "s":
        return String(date.getUTCSeconds());
      case "ss":
        return pad(date.getUTCSeconds());
      case "AM/PM":
        return hours < 12 ? "AM" : "PM";
      case "A/P":
        return hours < 12 ? "A" : "P";
      default:
        if (p.startsWith("[")) {
          // Elapsed time: hours, minutes or seconds past zero
          const total = Math.floor(ms / 1000);
          const unit = p[1]!;
          const value =
            unit === "h"
              ? Math.floor(total / 3600)
              : unit === "m"
                ? Math.floor(total / 60)
                : total;
          return pad(value, p.length - 2);
        }
        if (p.startsWith("mmmm")) return name(date, locale, { month: "long" });
        if (p.startsWith("dddd"))
          return name(date, locale, { weekday: "long" });
        if (p.startsWith("h")) return pad(hours);
        if (p.startsWith("s")) return pad(date.getUTCSeconds());
        if (p.startsWith("y")) return String(date.getUTCFullYear());
        return "";
    }
  });
  return out.join("");
}
