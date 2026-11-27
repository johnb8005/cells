// vCard (.vcf) reading and writing.
//
// Reads vCard 2.1 (Outlook), 3.0 (Google, Apple, most exports) and 4.0
// (RFC 6350), including folded lines, quoted-printable values, Apple's
// itemN.X-ABLabel custom labels and embedded photos. Writes 3.0 by default,
// since every address book imports it (Google, Apple, Outlook), or 4.0.
//
// Public keys are the KEY property, so they go wherever the vCard goes:
//   4.0  KEY:data:application/pgp-keys;base64,…   KEY;VALUE=text:ssh-ed25519 …
//   3.0  KEY;ENCODING=b;TYPE=PGP:…                 KEY;VALUE=text:ssh-ed25519 …
import {
  emptyAddress,
  emptyContact,
  emptyName,
  type Address,
  type ContactData,
  type ContactKey,
  type Typed,
} from "./contact";

export type VCardVersion = "2.1" | "3.0" | "4.0";

export interface ParsedContact extends ContactData {
  createdAt?: number;
  updatedAt?: number;
}

export interface ParseResult {
  contacts: ParsedContact[];
  /** The versions seen, in order of first appearance. */
  versions: VCardVersion[];
}

interface Line {
  group: string;
  name: string;
  params: Record<string, string[]>;
  value: string;
  /** The unfolded line as it was, for properties kept untouched. */
  raw: string;
}

// ---------------------------------------------------------------- reading

/** Joins folded lines (and quoted-printable soft breaks) into logical lines. */
export function unfold(text: string): string[] {
  const physical = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const out: string[] = [];
  for (const line of physical) {
    const prev = out.length ? out[out.length - 1]! : null;
    if (prev !== null && isQuotedPrintable(prev) && prev.endsWith("=")) {
      out[out.length - 1] = prev.slice(0, -1) + line;
    } else if (
      prev !== null &&
      (line.startsWith(" ") || line.startsWith("\t"))
    ) {
      out[out.length - 1] = prev + line.slice(1);
    } else if (line.trim() !== "") {
      out.push(line);
    }
  }
  return out;
}

function isQuotedPrintable(line: string): boolean {
  const head = line.slice(0, headEnd(line));
  return /;(ENCODING=)?QUOTED-PRINTABLE\b/i.test(head);
}

/** Where the name and parameters end (the first unquoted colon). */
function headEnd(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ":" && !quoted) return i;
  }
  return line.length;
}

const BARE_ENCODINGS = new Set([
  "QUOTED-PRINTABLE",
  "BASE64",
  "B",
  "8BIT",
  "7BIT",
]);

/** RFC 6868 parameter value escapes. */
const unescapeParam = (v: string) =>
  v.replace(/\^(\^|n|N|')/g, (_, c: string) =>
    c === "^" ? "^" : c === "'" ? '"' : "\n",
  );

function splitUnquoted(s: string, sep: string): string[] {
  const parts: string[] = [];
  let quoted = false;
  let cur = "";
  for (const ch of s) {
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (ch === sep && !quoted) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

export function parseLine(raw: string): Line | null {
  const end = headEnd(raw);
  if (end >= raw.length) return null;
  const head = raw.slice(0, end);
  let value = raw.slice(end + 1);
  const [nameWithGroup = "", ...paramParts] = splitUnquoted(head, ";");
  const dot = nameWithGroup.lastIndexOf(".");
  const group = dot >= 0 ? nameWithGroup.slice(0, dot) : "";
  const name = nameWithGroup
    .slice(dot + 1)
    .trim()
    .toUpperCase();
  const params: Record<string, string[]> = {};
  const add = (key: string, values: string[]) =>
    (params[key] = [...(params[key] ?? []), ...values]);
  for (const part of paramParts) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq < 0) {
      // vCard 2.1: bare TYPE values (HOME, CELL) and encodings
      const bare = part.trim().toUpperCase();
      if (BARE_ENCODINGS.has(bare)) add("ENCODING", [bare]);
      else add("TYPE", [bare]);
      continue;
    }
    const key = part.slice(0, eq).trim().toUpperCase();
    const values = splitUnquoted(part.slice(eq + 1), ",").map((v) =>
      unescapeParam(v.trim()),
    );
    add(key, values);
  }
  const encoding = (params.ENCODING?.[0] ?? "").toUpperCase();
  if (encoding === "QUOTED-PRINTABLE")
    value = decodeQuotedPrintable(value, params.CHARSET?.[0]);
  return { group: group.toLowerCase(), name, params, value, raw };
}

function decodeQuotedPrintable(value: string, charset = "utf-8"): string {
  const bytes: number[] = [];
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      for (const b of new TextEncoder().encode(ch)) bytes.push(b);
    }
  }
  try {
    return new TextDecoder(charset).decode(new Uint8Array(bytes));
  } catch {
    return new TextDecoder().decode(new Uint8Array(bytes));
  }
}

/** Unescapes a text value (\n, \, \; \\). */
export function unescapeText(v: string): string {
  return v.replace(/\\([\\,;:nN])/g, (_, c: string) =>
    c === "n" || c === "N" ? "\n" : c,
  );
}

/** Splits on separators that aren't escaped with a backslash. */
function splitEscaped(v: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = "";
  for (let i = 0; i < v.length; i++) {
    const ch = v[i]!;
    if (ch === "\\" && i + 1 < v.length) {
      cur += ch + v[i + 1];
      i++;
    } else if (ch === sep) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

const structured = (v: string) => splitEscaped(v, ";").map(unescapeText);
const listOf = (v: string) =>
  splitEscaped(v, ",")
    .map((s) => unescapeText(s).trim())
    .filter(Boolean);

const NOISE_TYPES = new Set(["internet", "pref", "x400", "encoding"]);
const IMAGE_TYPES = new Set([
  "jpeg",
  "jpg",
  "png",
  "gif",
  "bmp",
  "tiff",
  "webp",
]);

function typesOf(line: Line): { types: string[]; pref: boolean } {
  const all = (line.params.TYPE ?? []).flatMap((t) =>
    t.split(",").map((s) => s.trim().toLowerCase()),
  );
  const prefParam = line.params.PREF?.[0];
  const pref =
    all.includes("pref") || (prefParam !== undefined && prefParam !== "");
  const types = [...new Set(all.filter((t) => t && !NOISE_TYPES.has(t)))];
  return { types, pref };
}

function typed(line: Line, value: string): Typed {
  const { types, pref } = typesOf(line);
  const out: Typed = { value, types };
  if (pref) out.pref = true;
  return out;
}

/** Apple's labels: _$!<Mobile>!$_ is a standard kind, anything else custom. */
const APPLE_KINDS: Record<string, string> = {
  mobile: "cell",
  iphone: "iphone",
  home: "home",
  work: "work",
  main: "main",
  other: "other",
  homefax: "home,fax",
  workfax: "work,fax",
  otherfax: "fax",
  pager: "pager",
  homepage: "homepage",
};

function applyLabel(target: Typed | Address | ContactKey, label: string) {
  const m = /^_\$!<(.+)>!\$_$/.exec(label);
  if (m) {
    const kind = APPLE_KINDS[m[1]!.toLowerCase().replace(/\s+/g, "")];
    if (kind && "types" in target) {
      target.types = [
        ...new Set([
          ...kind.split(","),
          ...target.types.filter((t) => t !== "other"),
        ]),
      ];
      return;
    }
    target.label = m[1]!;
    return;
  }
  target.label = label;
}

const MEDIA_FOR_KEY_TYPE: Record<string, string> = {
  pgp: "application/pgp-keys",
  gpg: "application/pgp-keys",
  x509: "application/pkix-cert",
  ssh: "application/x-ssh-key",
};

function mediaTypeFrom(line: Line, image = false): string | undefined {
  const explicit = line.params.MEDIATYPE?.[0];
  if (explicit) return explicit.toLowerCase();
  const types = (line.params.TYPE ?? []).map((t) => t.toLowerCase());
  for (const t of types) {
    if (t.includes("/")) return t;
    if (image && IMAGE_TYPES.has(t)) return `image/${t === "jpg" ? "jpeg" : t}`;
    if (!image && MEDIA_FOR_KEY_TYPE[t]) return MEDIA_FOR_KEY_TYPE[t];
  }
  return undefined;
}

const isBinary = (line: Line) => {
  const e = (line.params.ENCODING?.[0] ?? "").toUpperCase();
  return e === "B" || e === "BASE64";
};

const looksLikeUri = (v: string) => /^[a-z][a-z0-9+.-]*:[^\s]/i.test(v);

function photoOf(line: Line): string {
  const value = line.value.trim();
  if (isBinary(line)) {
    const type = mediaTypeFrom(line, true) ?? "image/jpeg";
    return `data:${type};base64,${value.replace(/\s+/g, "")}`;
  }
  return looksLikeUri(value) ? value : "";
}

function keyOf(line: Line, version: VCardVersion): ContactKey | null {
  const mediaType = mediaTypeFrom(line);
  const valueType = (line.params.VALUE?.[0] ?? "").toLowerCase();
  let value: string;
  let keepType = mediaType;
  if (isBinary(line)) {
    const b64 = line.value.replace(/\s+/g, "");
    value = `data:${mediaType ?? "application/octet-stream"};base64,${b64}`;
    keepType = undefined;
  } else if (valueType === "text") {
    value = unescapeText(line.value).trim();
  } else if (
    valueType === "uri" ||
    (version === "4.0" && looksLikeUri(line.value))
  ) {
    value = line.value.trim();
    if (value.startsWith("data:")) keepType = undefined;
  } else {
    value = unescapeText(line.value).trim();
  }
  if (!value) return null;
  const key: ContactKey = { value };
  if (keepType) key.mediaType = keepType;
  if (typesOf(line).pref) key.pref = true;
  return key;
}

/** YYYY-MM-DD, --MM-DD, or "" when the value isn't a date we know. */
export function normaliseBirthday(value: string, omitYear?: string): string {
  const v = value.trim();
  let m = /^(\d{4})-?(\d{2})-?(\d{2})(?:T.*)?$/.exec(v);
  if (m) {
    const [, y, mo, d] = m;
    // Apple writes a year it doesn't know as 1604 (with X-APPLE-OMIT-YEAR)
    if (omitYear === y || y === "1604") return `--${mo}-${d}`;
    return `${y}-${mo}-${d}`;
  }
  m = /^--(\d{2})-?(\d{2})$/.exec(v);
  if (m) return `--${m[1]}-${m[2]}`;
  return "";
}

function parseTimestamp(value: string): number | undefined {
  const m =
    /^(\d{4})-?(\d{2})-?(\d{2})(?:T(\d{2}):?(\d{2}):?(\d{2})(?:[.,]\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(
      value.trim(),
    );
  if (!m) return undefined;
  const [, y, mo, d, h = "0", mi = "0", s = "0", zone] = m;
  let t = Date.UTC(+y!, +mo! - 1, +d!, +h, +mi, +s);
  if (zone && zone !== "Z") {
    const zm = /([+-])(\d{2}):?(\d{2})/.exec(zone)!;
    const offset = (+zm[2]! * 60 + +zm[3]!) * 60_000;
    t += zm[1] === "+" ? -offset : offset;
  }
  return Number.isFinite(t) ? t : undefined;
}

/** Properties Desk doesn't keep, because it writes its own. */
const DROPPED = new Set([
  "VERSION",
  "PRODID",
  "LABEL",
  "KIND",
  "SOURCE",
  "NAME",
  "PROFILE",
  "MAILER",
]);

/** Reads every contact in a .vcf file. */
export function parseVCards(text: string): ParseResult {
  const contacts: ParsedContact[] = [];
  const versions: VCardVersion[] = [];
  let card: ParsedContact | null = null;
  let version: VCardVersion = "3.0";
  let depth = 0;
  /** Group → the field it labels, and labels seen before their field. */
  let groups = new Map<string, Typed | Address | ContactKey>();
  let labels = new Map<string, { label: string; raw: string }>();

  for (const raw of unfold(text)) {
    const line = parseLine(raw);
    if (!line) continue;
    const upperValue = line.value.trim().toUpperCase();
    if (line.name === "BEGIN" && upperValue === "VCARD") {
      depth++;
      if (depth === 1) {
        card = { ...emptyContact() };
        version = "3.0";
        groups = new Map();
        labels = new Map();
      }
      continue;
    }
    if (line.name === "END" && upperValue === "VCARD") {
      depth--;
      if (depth === 0 && card) {
        for (const [group, { label, raw: line }] of labels) {
          const target = groups.get(group);
          // A label for a field Desk doesn't read stays with that field
          if (target) applyLabel(target, label);
          else card.extra.push(line);
        }
        contacts.push(card);
        card = null;
      }
      continue;
    }
    if (!card || depth !== 1) continue;

    const remember = (target: Typed | Address | ContactKey) => {
      if (line.group) groups.set(line.group, target);
    };

    switch (line.name) {
      case "VERSION": {
        const v = line.value.trim();
        version = v === "2.1" || v === "4.0" ? v : "3.0";
        if (!versions.includes(version)) versions.push(version);
        break;
      }
      case "UID":
        card.uid = line.value.trim();
        break;
      case "FN":
        card.name = unescapeText(line.value).trim();
        break;
      case "N": {
        const [
          family = "",
          given = "",
          additional = "",
          prefix = "",
          suffix = "",
        ] = structured(line.value).map((s) =>
          s
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)
            .join(" "),
        );
        card.n = { family, given, additional, prefix, suffix };
        break;
      }
      case "NICKNAME":
        card.nickname = listOf(line.value).join(", ");
        break;
      case "ORG": {
        const [org = "", ...units] = structured(line.value).map((s) =>
          s.trim(),
        );
        card.org = org;
        card.department = units.filter(Boolean).join(", ");
        break;
      }
      case "TITLE":
        card.title = unescapeText(line.value).trim();
        break;
      case "EMAIL": {
        const value = unescapeText(line.value)
          .trim()
          .replace(/^mailto:/i, "");
        if (!value) break;
        const t = typed(line, value);
        card.emails.push(t);
        remember(t);
        break;
      }
      case "TEL": {
        const value = unescapeText(line.value).trim().replace(/^tel:/i, "");
        if (!value) break;
        const t = typed(line, value);
        card.phones.push(t);
        remember(t);
        break;
      }
      case "URL": {
        const value = unescapeText(line.value).trim();
        if (!value) break;
        const t = typed(line, value);
        card.urls.push(t);
        remember(t);
        break;
      }
      case "ADR": {
        const [
          poBox = "",
          extended = "",
          street = "",
          locality = "",
          region = "",
          postalCode = "",
          country = "",
        ] = structured(line.value).map((s) => s.trim());
        const { types, pref } = typesOf(line);
        const adr: Address = {
          ...emptyAddress(types),
          poBox,
          extended,
          street,
          locality,
          region,
          postalCode,
          country,
        };
        if (pref) adr.pref = true;
        if (
          [poBox, extended, street, locality, region, postalCode, country].some(
            Boolean,
          )
        ) {
          card.addresses.push(adr);
          remember(adr);
        }
        break;
      }
      case "BDAY": {
        const b = normaliseBirthday(
          line.value,
          line.params["X-APPLE-OMIT-YEAR"]?.[0],
        );
        if (b) card.birthday = b;
        else card.extra.push(raw);
        break;
      }
      case "NOTE": {
        const note = unescapeText(line.value);
        card.note = card.note ? `${card.note}\n${note}` : note;
        break;
      }
      case "PHOTO": {
        const photo = photoOf(line);
        if (photo && !card.photo) card.photo = photo;
        break;
      }
      case "KEY": {
        const key = keyOf(line, version);
        if (key) {
          card.keys.push(key);
          remember(key);
        }
        break;
      }
      case "CATEGORIES":
        card.categories.push(...listOf(line.value));
        break;
      case "REV": {
        const t = parseTimestamp(line.value);
        if (t !== undefined) card.updatedAt = t;
        break;
      }
      case "X-ABLABEL":
        if (line.group)
          labels.set(line.group, {
            label: unescapeText(line.value).trim(),
            raw,
          });
        else card.extra.push(raw);
        break;
      default:
        if (!DROPPED.has(line.name)) card.extra.push(raw);
    }
  }
  for (const c of contacts) {
    c.categories = [...new Set(c.categories)];
    if (!c.name)
      c.name = [c.n.prefix, c.n.given, c.n.additional, c.n.family, c.n.suffix]
        .filter(Boolean)
        .join(" ");
  }
  return { contacts, versions };
}

// ---------------------------------------------------------------- writing

export interface SerializeOptions {
  version?: "3.0" | "4.0";
  /** Defaults to now. */
  now?: number;
}

/** Escapes a text value. */
export function escapeText(v: string): string {
  return v
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function paramValue(v: string): string {
  const escaped = v
    .replace(/\^/g, "^^")
    .replace(/\n/g, "^n")
    .replace(/"/g, "^'");
  return /[,;:\s^]/.test(escaped) || escaped !== v ? `"${escaped}"` : escaped;
}

/** Folds a line at 75 octets without splitting a character. */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    if (size + n > limit) {
      out.push(cur);
      cur = "";
      size = 0;
      limit = 74; // continuation lines start with a space
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function stamp(t: number): string {
  return new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
}

const DATA_URI = /^data:([^;,]*)((?:;[^;,]*)*?)(;base64)?,(.*)$/s;

interface Prop {
  name: string;
  params?: [string, string][];
  value: string;
  label?: string;
}

/** Writes contacts as one .vcf file. */
export function serializeVCards(
  contacts: (ContactData & { updatedAt?: number })[],
  options: SerializeOptions = {},
): string {
  return contacts.map((c) => serializeVCard(c, options)).join("");
}

export function serializeVCard(
  c: ContactData & { updatedAt?: number },
  options: SerializeOptions = {},
): string {
  const v4 = options.version === "4.0";
  const props: Prop[] = [];
  const push = (p: Prop) => props.push(p);

  const typeParams = (
    types: string[],
    pref?: boolean,
    extra: string[] = [],
  ): [string, string][] => {
    const list = [...extra, ...types.filter((t) => t && !extra.includes(t))];
    const out: [string, string][] = [];
    if (v4) {
      if (list.length)
        out.push(["TYPE", list.map((t) => t.toLowerCase()).join(",")]);
      if (pref) out.push(["PREF", "1"]);
    } else {
      const all = list.map((t) => t.toUpperCase());
      if (pref) all.push("pref");
      if (all.length) out.push(["TYPE", all.join(",")]);
    }
    return out;
  };

  push({
    name: "FN",
    value: escapeText(
      c.name || [c.n.given, c.n.family].filter(Boolean).join(" ") || c.org,
    ),
  });
  const n = c.n ?? emptyName();
  push({
    name: "N",
    value: [n.family, n.given, n.additional, n.prefix, n.suffix]
      .map(escapeText)
      .join(";"),
  });
  if (c.nickname)
    push({
      name: "NICKNAME",
      value: escapeText(c.nickname).replace(/\\,\s*/g, ","),
    });
  if (c.org || c.department)
    push({
      name: "ORG",
      value: [c.org, ...c.department.split(/,\s*/).filter(Boolean)]
        .map(escapeText)
        .join(";"),
    });
  if (c.title) push({ name: "TITLE", value: escapeText(c.title) });

  for (const e of c.emails)
    push({
      name: "EMAIL",
      params: typeParams(e.types, e.pref, v4 ? [] : ["internet"]),
      value: escapeText(e.value),
      label: e.label,
    });
  for (const t of c.phones)
    push({
      name: "TEL",
      params: typeParams(t.types, t.pref),
      value: escapeText(t.value),
      label: t.label,
    });
  for (const a of c.addresses)
    push({
      name: "ADR",
      params: typeParams(a.types, a.pref),
      value: [
        a.poBox,
        a.extended,
        a.street,
        a.locality,
        a.region,
        a.postalCode,
        a.country,
      ]
        .map(escapeText)
        .join(";"),
      label: a.label,
    });
  for (const u of c.urls)
    push({
      name: "URL",
      params: typeParams(u.types, u.pref),
      value: u.value,
      label: u.label,
    });

  if (c.birthday) {
    const b = c.birthday;
    push({ name: "BDAY", value: v4 ? b.replace(/(\d)-(\d)/g, "$1$2") : b });
  }
  if (c.note) push({ name: "NOTE", value: escapeText(c.note) });

  if (c.photo) {
    const m = DATA_URI.exec(c.photo);
    if (v4 || !m || !m[3])
      push({
        name: "PHOTO",
        params: !v4 && !m ? [["VALUE", "uri"]] : [],
        value: c.photo,
      });
    else {
      const sub = (m[1] || "image/jpeg").split("/")[1]!.toUpperCase();
      push({
        name: "PHOTO",
        params: [
          ["ENCODING", "b"],
          ["TYPE", sub],
        ],
        value: m[4]!,
      });
    }
  }

  for (const k of c.keys) push(keyProp(k, v4));

  if (c.categories.length)
    push({ name: "CATEGORIES", value: c.categories.map(escapeText).join(",") });

  // Groups for custom labels; skip any the kept lines already use
  const used = new Set(
    c.extra
      .map((l) => /^([A-Za-z0-9-]+)\./.exec(l)?.[1]?.toLowerCase())
      .filter(Boolean),
  );
  let item = 0;
  const nextGroup = () => {
    do item++;
    while (used.has(`item${item}`));
    return `item${item}`;
  };

  const lines: string[] = [
    "BEGIN:VCARD",
    `VERSION:${v4 ? "4.0" : "3.0"}`,
    "PRODID:-//Desk//Contacts//EN",
  ];
  if (c.uid) lines.push(`UID:${c.uid}`);
  for (const p of props) {
    const params = (p.params ?? [])
      .map(([k, v]) => `;${k}=${k === "TYPE" ? v : paramValue(v)}`)
      .join("");
    if (p.label) {
      const g = nextGroup();
      lines.push(`${g}.${p.name}${params}:${p.value}`);
      lines.push(`${g}.X-ABLabel:${escapeText(p.label)}`);
    } else lines.push(`${p.name}${params}:${p.value}`);
  }
  lines.push(`REV:${stamp(c.updatedAt ?? options.now ?? Date.now())}`);
  lines.push(...c.extra);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function keyProp(k: ContactKey, v4: boolean): Prop {
  const params: [string, string][] = [];
  const value = k.value.trim();
  const m = DATA_URI.exec(value);
  const isUri = !!m || looksLikeUri(value);
  if (v4) {
    if (!isUri) params.push(["VALUE", "text"]);
    if (k.mediaType && !m) params.push(["MEDIATYPE", k.mediaType]);
    if (k.pref) params.push(["PREF", "1"]);
    return {
      name: "KEY",
      params,
      value: isUri ? value : escapeText(value),
      label: k.label,
    };
  }
  const typeWith = (...t: (string | undefined)[]) =>
    [...t, k.pref ? "pref" : undefined].filter(Boolean).join(",");
  if (m && m[3]) {
    const type = (m[1] || "application/octet-stream").toLowerCase();
    const short =
      type === "application/pgp-keys"
        ? "PGP"
        : type === "application/pkix-cert"
          ? "X509"
          : type;
    params.push(["ENCODING", "b"], ["TYPE", typeWith(short)]);
    return {
      name: "KEY",
      params,
      value: m[4]!.replace(/\s+/g, ""),
      label: k.label,
    };
  }
  if (isUri) {
    params.push(["VALUE", "uri"]);
    if (typeWith(k.mediaType)) params.push(["TYPE", typeWith(k.mediaType)]);
    return { name: "KEY", params, value, label: k.label };
  }
  params.push(["VALUE", "text"]);
  if (typeWith(k.mediaType)) params.push(["TYPE", typeWith(k.mediaType)]);
  return { name: "KEY", params, value: escapeText(value), label: k.label };
}

/** A file name for an export: "Ada Lovelace.vcf". */
export function vcfFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${safe || "Contacts"}.vcf`;
}
