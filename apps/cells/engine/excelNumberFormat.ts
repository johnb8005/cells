// Excel number format codes ("$"#,##0.00, 0.00%, #,##0.00 "€",
// #,##0_);[Red](#,##0), 0.0E+00 …), shown the way Excel shows them.
// A cell from a file keeps its code as the number format "excel:<code>",
// and saving writes the code back, so the file round-trips. Dates and
// times have their own formats (dates.ts); a date code from a file that
// says more than the locale's short date (names, day/month order, a 24-hour
// clock) is kept here and shown by excelDateFormat.ts.

import { dateKindFromExcelFormat } from "./dates";
import { formatExcelDate } from "./excelDateFormat";

export const EXCEL_FORMAT_PREFIX = "excel:";

/** Codes that need nothing special: shown with Cells' own default. */
const GENERAL = /^(general|@|)$/i;

/**
 * The number format Cells keeps for an Excel code, or null when the code
 * is General (or text) and the default display is right.
 */
export function numberFormatFromExcel(code: string | undefined): string | null {
  if (!code || GENERAL.test(code.trim())) return null;
  return EXCEL_FORMAT_PREFIX + code;
}

export function isExcelFormat(format: string | undefined): boolean {
  return !!format?.startsWith(EXCEL_FORMAT_PREFIX);
}

export function excelCode(format: string): string {
  return format.slice(EXCEL_FORMAT_PREFIX.length);
}

/** Split a code into its ;-separated sections (not inside quotes). */
export function sections(code: string): string[] {
  const out: string[] = [];
  let current = "";
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!;
    if (ch === '"') {
      const end = code.indexOf('"', i + 1);
      const stop = end < 0 ? code.length : end + 1;
      current += code.slice(i, stop);
      i = stop - 1;
    } else if (ch === "\\" && i + 1 < code.length) {
      current += code.slice(i, i + 2);
      i++;
    } else if (ch === ";") {
      out.push(current);
      current = "";
    } else current += ch;
  }
  out.push(current);
  return out;
}

type Piece = { literal: string } | { number: true } | { fill: string };

/**
 * Marks where a format's "*x" repeats x to fill the cell, followed by x:
 * Excel's accounting formats put "$" at the cell's left and the amount at
 * its right this way. Only kept when asked for (the grid and printing).
 */
export const FILL_MARK = "\u001F";

/** Text split at its fill mark: what goes left, the fill character, and what goes right. */
export function splitFill(
  text: string,
): { before: string; fill: string; after: string } | null {
  const at = text.indexOf(FILL_MARK);
  if (at < 0) return null;
  return {
    before: text.slice(0, at),
    fill: text[at + 1] ?? " ",
    after: text.slice(at + 2).replaceAll(FILL_MARK, ""),
  };
}

/** Text without its fill mark, for places that show it on one line. */
export function withoutFill(text: string): string {
  const parts = splitFill(text);
  return parts ? parts.before + parts.after : text;
}

/**
 * One section's parts: the literal text around the number, and the
 * number's own layout (digits, decimals, thousands, percent, exponent).
 */
function parseSection(section: string) {
  const pieces: Piece[] = [];
  let pattern = "";
  let inNumber = false;
  let percent = 0;
  let literal = "";
  const flush = () => {
    if (literal) pieces.push({ literal });
    literal = "";
  };
  for (let i = 0; i < section.length; i++) {
    const ch = section[i]!;
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      literal += section.slice(i + 1, end < 0 ? section.length : end);
      i = end < 0 ? section.length : end;
    } else if (ch === "\\") {
      literal += section[i + 1] ?? "";
      i++;
    } else if (ch === "_") {
      // Room for a character (aligns positives with negatives' brackets)
      literal += " ";
      i++;
    } else if (ch === "*") {
      // Repeat the next character to fill the cell
      flush();
      if (!pieces.some((p) => "fill" in p))
        pieces.push({ fill: section[i + 1] ?? " " });
      i++;
    } else if (ch === "[") {
      const end = section.indexOf("]", i);
      const inner = section.slice(i + 1, end < 0 ? section.length : end);
      // [$€-407] is a currency symbol; [Red], [>=100] are not shown
      const currency = /^\$([^-\]]*)/.exec(inner);
      if (currency) literal += currency[1];
      i = end < 0 ? section.length : end;
    } else if (
      /[0#?.,]/.test(ch) ||
      (inNumber && /[Ee+\-]/.test(ch) && /[Ee]/.test(pattern + ch))
    ) {
      if (!inNumber) {
        flush();
        pieces.push({ number: true });
        inNumber = true;
      }
      pattern += ch;
    } else if (ch === "%") {
      percent++;
      literal += "%";
    } else {
      literal += ch;
    }
  }
  flush();
  return { pieces, pattern, percent };
}

/** The digits of `value` laid out like a pattern such as #,##0.00 or 0.0E+00. */
function layoutNumber(value: number, pattern: string, locale: string): string {
  const exp = /[Ee][+-]?/.exec(pattern);
  if (exp) {
    const mantissa = pattern.slice(0, exp.index);
    const decimals = (mantissa.split(".")[1] ?? "").replace(
      /[^0#?]/g,
      "",
    ).length;
    const [m, e] = value.toExponential(decimals).split("e");
    const expDigits = pattern.slice(exp.index + exp[0].length).length || 2;
    const n = Number(e);
    const sign = n < 0 ? "-" : exp[0].includes("+") ? "+" : "";
    return `${m}E${sign}${String(Math.abs(n)).padStart(expDigits, "0")}`;
  }
  // Commas right after the digits divide by 1000 each
  let scaled = value;
  const trailing = /,+$/.exec(pattern.replace(/\.$/, ""));
  let body = pattern;
  if (trailing) {
    scaled = value / 1000 ** trailing[0].length;
    body = pattern.slice(0, pattern.length - trailing[0].length);
  }
  const [int = "", frac = ""] = body.split(".");
  const minDecimals = frac.replace(/[^0?]/g, "").length;
  const maxDecimals = frac.replace(/[^0#?]/g, "").length;
  const minInt = int.replace(/[^0]/g, "").length;
  const text = new Intl.NumberFormat(locale, {
    useGrouping: int.includes(","),
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
    minimumIntegerDigits: Math.max(1, minInt),
  }).format(scaled);
  // A pattern with no 0 before the point shows .5, not 0.5; each ? holds
  // a space instead ("-"?? shows a dash for zero, lined up with the digits)
  const spaces = int.replace(/[^?]/g, "").length;
  if (minInt === 0 && Math.abs(scaled) < 1 && text.startsWith("0"))
    return spaces ? " ".repeat(spaces) + text.slice(1) : text.slice(1) || "0";
  return text;
}

/** A number as an Excel format code shows it. */
export function formatExcelNumber(
  value: number,
  code: string,
  locale = "en-US",
  options: { fill?: boolean } = {},
): string {
  const parts = sections(code);
  // Which section: positive;negative;zero;text
  let section = parts[0]!;
  let abs = false;
  if (value < 0 && parts.length > 1 && parts[1]!.trim() !== "") {
    section = parts[1]!;
    abs = true;
  } else if (value === 0 && parts.length > 2) {
    section = parts[2]!;
  }
  // Dates and times: a serial number shown with its date/time code
  if (dateKindFromExcelFormat(parts[0])) {
    return formatExcelDate(value, parts[0]!, locale);
  }
  if (GENERAL.test(section.replace(/\[[^\]]*\]/g, "").trim())) {
    return String(abs ? Math.abs(value) : value);
  }
  const { pieces, pattern, percent } = parseSection(section);
  let n = abs ? Math.abs(value) : value;
  n *= 100 ** percent;
  const text = (p: Piece, digits: string) =>
    "literal" in p
      ? p.literal
      : "fill" in p
        ? options.fill
          ? FILL_MARK + p.fill
          : ""
        : digits;
  if (!pattern) {
    // A section of only text ("-" for zero, say)
    return pieces.map((p) => text(p, "")).join("");
  }
  const digits = layoutNumber(Math.abs(n), pattern, locale);
  const negative = n < 0 && /[1-9]/.test(digits);
  return (negative ? "-" : "") + pieces.map((p) => text(p, digits)).join("");
}
