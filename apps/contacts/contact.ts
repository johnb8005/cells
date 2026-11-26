// A contact, close to the vCard it comes from (RFC 6350 / 2426). Contacts
// are kept as a .vcf file, so every field here maps to a vCard property and
// anything Desk doesn't show is kept as it came (`extra`) so it survives a
// round trip through Desk.

/** An email, phone or web address with its kinds (home, work, cell…). */
export interface Typed {
  value: string;
  /** Lower case vCard TYPE values, plus a custom label if there was one. */
  types: string[];
  /** Apple's X-ABLabel or a custom label ("Assistant", "Signal"). */
  label?: string;
  pref?: boolean;
}

export interface Address {
  types: string[];
  label?: string;
  pref?: boolean;
  poBox: string;
  extended: string;
  street: string;
  locality: string;
  region: string;
  postalCode: string;
  country: string;
}

/**
 * A public key (vCard KEY). The value is what the file had: a URI (a data:
 * URI with the key bytes, an https: link, an openpgp4fpr: fingerprint) or the
 * key as text (a PGP armored block, an ssh- line, a base64 or JWK key).
 */
export interface ContactKey {
  value: string;
  /** application/pgp-keys, application/x-ssh-key, application/jwk+json… */
  mediaType?: string;
  label?: string;
  pref?: boolean;
}

export interface StructuredName {
  family: string;
  given: string;
  additional: string;
  prefix: string;
  suffix: string;
}

export interface Contact {
  id: string;
  /** vCard UID: the same contact across devices and files. */
  uid: string;
  /** Formatted name (FN): how the contact is shown. */
  name: string;
  n: StructuredName;
  nickname: string;
  org: string;
  department: string;
  title: string;
  emails: Typed[];
  phones: Typed[];
  addresses: Address[];
  urls: Typed[];
  /** YYYY-MM-DD, or --MM-DD when the year isn't known. */
  birthday: string;
  note: string;
  /** A data: URI or a link. */
  photo: string;
  keys: ContactKey[];
  categories: string[];
  /** Properties Desk doesn't edit, kept as vCard lines for the round trip. */
  extra: string[];
  createdAt: number;
  updatedAt: number;
}

export const emptyName = (): StructuredName => ({
  family: "",
  given: "",
  additional: "",
  prefix: "",
  suffix: "",
});

export const emptyAddress = (types: string[] = ["home"]): Address => ({
  types,
  poBox: "",
  extended: "",
  street: "",
  locality: "",
  region: "",
  postalCode: "",
  country: "",
});

/** The editable part of a contact (what a vCard file holds). */
export type ContactData = Omit<Contact, "id" | "createdAt" | "updatedAt">;

export function emptyContact(): ContactData {
  return {
    uid: "",
    name: "",
    n: emptyName(),
    nickname: "",
    org: "",
    department: "",
    title: "",
    emails: [],
    phones: [],
    addresses: [],
    urls: [],
    birthday: "",
    note: "",
    photo: "",
    keys: [],
    categories: [],
    extra: [],
  };
}

/** The structured name as one line, in reading order. */
export function joinName(n: StructuredName): string {
  return [n.prefix, n.given, n.additional, n.family, n.suffix]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" ");
}

/** What to call a contact: its name, else its company, email or phone. */
export function displayName(
  c: Pick<ContactData, "name" | "n" | "org" | "emails" | "phones">,
): string {
  return (
    c.name.trim() ||
    joinName(c.n) ||
    c.org.trim() ||
    c.emails[0]?.value ||
    c.phones[0]?.value ||
    ""
  );
}

/** Sort key: family name first when there is one, like address books do. */
export function sortKey(c: ContactData): string {
  const family = c.n.family.trim();
  const given = c.n.given.trim();
  const key = family ? `${family} ${given}` : displayName(c);
  return key.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** The letter a contact is listed under, or "#". */
export function indexLetter(c: ContactData): string {
  const first = sortKey(c).charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

export function initials(c: ContactData): string {
  const given = c.n.given.trim();
  const family = c.n.family.trim();
  if (given || family)
    return `${given.charAt(0)}${family.charAt(0)}`.toUpperCase();
  const words = displayName(c).split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();
}

const KIND_LABELS: Record<string, string> = {
  home: "Home",
  work: "Work",
  cell: "Mobile",
  mobile: "Mobile",
  iphone: "iPhone",
  main: "Main",
  fax: "Fax",
  pager: "Pager",
  voice: "",
  text: "",
  internet: "",
  pref: "",
  other: "Other",
  x400: "",
};

/** "Mobile", "Work", a custom label, or "" when nothing says. */
export function kindLabel(t: Pick<Typed, "types" | "label">): string {
  if (t.label) return t.label;
  const labels = t.types
    .map((type) => KIND_LABELS[type] ?? type.replace(/^x-/, ""))
    .filter(Boolean);
  const fax = labels.includes("Fax");
  const first = labels.find((l) => l !== "Fax");
  if (fax) return first ? `${first} fax` : "Fax";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
}

/** A short description of a key: its kind, from its media type or shape. */
export function keyKind(key: ContactKey): string {
  const type = keyMediaType(key);
  const v = key.value.trim();
  if (
    type.includes("pgp") ||
    /^-----BEGIN PGP/.test(v) ||
    v.startsWith("openpgp4fpr:")
  )
    return "OpenPGP";
  if (type.includes("ssh") || /^(ssh-|ecdsa-sha2-|sk-)/.test(v)) return "SSH";
  if (
    type.includes("x509") ||
    type.includes("pkix") ||
    /^-----BEGIN CERTIFICATE/.test(v)
  )
    return "X.509";
  if (type.includes("jwk") || /^\{\s*"(kty|crv|x)"/.test(v)) return "JWK";
  if (type.includes("age") || /^age1[0-9a-z]+$/.test(v)) return "age";
  if (/^https?:/i.test(v)) return "Link";
  if (key.label) return key.label;
  return "Public key";
}

/** The key's media type, from the property or its data: URI. */
export function keyMediaType(key: ContactKey): string {
  if (key.mediaType) return key.mediaType.toLowerCase();
  const m = /^data:([^;,]+)/i.exec(key.value.trim());
  return m ? m[1]!.toLowerCase() : "";
}
