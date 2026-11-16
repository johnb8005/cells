// Insert > Link (Ctrl+K), like Excel's hyperlinks: a cell links to a web
// page, an email address, or a place in the workbook ("#Sheet2!A1", or a
// named range). The address lives in the cell's format, so it is copied,
// filled, undone and saved with the cell. Pure helpers; linkOps.ts edits.

/** A link to somewhere in this workbook: "#Data!B2", "#B2" or "#Sales". */
export const isInternalLink = (link: string) => link.startsWith("#");

const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/;
const SCHEME = /^(https?:|mailto:|tel:)/i;
const WWW = /^www\.[^\s.]+\.[^\s]+$/i;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i;

/**
 * What a typed address means: a web address gets https://, an email
 * address mailto:, a cell or a name "#". Returns null for anything that
 * can't be a link (unsafe schemes like javascript: included).
 */
export function normalizeLink(text: string): string | null {
  const t = text.trim();
  // In-workbook links may have spaces (sheet names); addresses can't
  if (isInternalLink(t)) return t.length > 1 ? t : null;
  if (!t || /\s/.test(t)) return null;
  if (SCHEME.test(t)) {
    try {
      const url = new URL(t);
      return url.protocol === "mailto:" || url.protocol === "tel:" || url.host
        ? t
        : null;
    } catch {
      return null;
    }
  }
  if (EMAIL.test(t)) return `mailto:${t}`;
  if (WWW.test(t) || DOMAIN.test(t)) return `https://${t}`;
  // Anything with a scheme we don't open (javascript:, file:, data:...)
  if (/^[a-z][\w+.-]*:/i.test(t)) return null;
  return null;
}

/**
 * The link a typed value makes on its own, like Excel's "Internet and
 * network paths with hyperlinks": http(s)://… , www.… or an email address.
 */
export function autoLink(text: string): string | null {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t) || WWW.test(t) || EMAIL.test(t)) {
    return normalizeLink(t);
  }
  return null;
}

/** A link as people read it: no https://, no mailto:. */
export function linkLabel(link: string): string {
  return link
    .replace(/^mailto:/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/\/$/, "");
}

/** The colour of linked text when the cell has no colour of its own. */
export const LINK_COLOR = "#1155cc";
