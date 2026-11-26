import { describe, expect, test } from "bun:test";
import { displayName, keyKind, kindLabel } from "../contact";
import {
  fold,
  normaliseBirthday,
  parseVCards,
  serializeVCards,
  unfold,
} from "../vcard";

const crlf = (lines: string[]) => lines.join("\r\n") + "\r\n";

// The shape of a Google Contacts export (vCard 3.0)
const GOOGLE = crlf([
  "BEGIN:VCARD",
  "VERSION:3.0",
  "FN:Ada Lovelace",
  "N:Lovelace;Ada;;;",
  "NICKNAME:Countess",
  "EMAIL;TYPE=INTERNET;TYPE=HOME:ada@example.com",
  "EMAIL;TYPE=INTERNET;TYPE=WORK:ada@engine.example",
  "TEL;TYPE=CELL:+44 20 7946 0000",
  "item1.TEL:+44 20 7946 0001",
  "item1.X-ABLabel:Signal",
  "ADR;TYPE=HOME:;;12 St James's Square;London;;SW1Y 4JH;United Kingdom",
  "ORG:Analytical Engine Ltd",
  "TITLE:Mathematician",
  "BDAY:1815-12-10",
  "item2.URL:https\\://ada.example",
  "item2.X-ABLabel:_$!<HomePage>!$_",
  "NOTE:First programmer\\, really.\\nLine two",
  "PHOTO:https://lh3.googleusercontent.com/abc",
  "CATEGORIES:myContacts,Friends",
  "END:VCARD",
]);

// The shape of an Apple Contacts export (vCard 3.0, folded base64 photo)
const APPLE = crlf([
  "BEGIN:VCARD",
  "VERSION:3.0",
  "PRODID:-//Apple Inc.//macOS 14.0//EN",
  "N:Hopper;Grace;Brewster Murray;Rear Admiral;",
  "FN:Rear Admiral Grace Brewster Murray Hopper",
  "ORG:US Navy;Computing",
  "item1.EMAIL;type=INTERNET;type=pref:grace@navy.example",
  "item1.X-ABLabel:_$!<Other>!$_",
  "TEL;type=CELL;type=VOICE;type=pref:(555) 010-0000",
  "TEL;type=WORK;type=FAX:(555) 010-0001",
  "item2.ADR;type=WORK;type=pref:;;1 Navy Way;Arlington;VA;22202;USA",
  "item2.X-ABADR:us",
  "BDAY;X-APPLE-OMIT-YEAR=1604:1604-12-09",
  "item3.X-ABDATE;type=pref:1943-12-01",
  "item3.X-ABLabel:_$!<Anniversary>!$_",
  "PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLD",
  " BkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/",
  "UID:6b3c4b1e-3f7e-4a43-9c1f-6b3e1b2c3d4e",
  "X-ABShowAs:PERSON",
  "END:VCARD",
]);

// The shape of an Outlook export (vCard 2.1, quoted-printable)
const OUTLOOK = crlf([
  "BEGIN:VCARD",
  "VERSION:2.1",
  "N;LANGUAGE=en-us:Ångström;Anders",
  "FN:Anders Ångström",
  "ORG:Uppsala Universitet",
  "TEL;WORK;VOICE:+46 18 471 0000",
  "TEL;CELL;VOICE:+46 70 000 0000",
  "ADR;WORK;PREF:;;Box 516;Uppsala;;751 20;Sweden",
  "LABEL;WORK;PREF;ENCODING=QUOTED-PRINTABLE:Box 516=0D=0AUppsala 751 20",
  "EMAIL;PREF;INTERNET:anders@uu.example",
  "NOTE;ENCODING=QUOTED-PRINTABLE;CHARSET=UTF-8:Spectral lines =C3=A5=",
  "nd more",
  "PHOTO;TYPE=JPEG;ENCODING=BASE64:",
  "  /9j/4AAQSkZJRgABAQ",
  "  AAAQABAAD",
  "",
  "X-MS-OL-DEFAULT-POSTAL-ADDRESS:2",
  "REV:20261120T101010Z",
  "END:VCARD",
]);

// vCard 4.0 with keys
const V4 = crlf([
  "BEGIN:VCARD",
  "VERSION:4.0",
  "UID:urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1",
  "FN:Alan Turing",
  "N:Turing;Alan;Mathison;;",
  "EMAIL;TYPE=work;PREF=1:alan@bletchley.example",
  'TEL;VALUE=uri;TYPE="voice,cell":tel:+44-1234-567890',
  "BDAY:--0623",
  "KEY:data:application/pgp-keys;base64,mQINBGRhbGFu",
  "KEY;MEDIATYPE=application/pgp-keys:https://keys.example/alan.asc",
  "KEY;VALUE=text:ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAlan alan@laptop",
  "IMPP;PREF=1:xmpp:alan@example.com",
  "REV:2026-11-01T09:30:00Z",
  "END:VCARD",
]);

describe("reading vCards", () => {
  test("a Google Contacts export", () => {
    const { contacts, versions } = parseVCards(GOOGLE);
    expect(versions).toEqual(["3.0"]);
    const [c] = contacts;
    expect(c!.name).toBe("Ada Lovelace");
    expect(c!.n.family).toBe("Lovelace");
    expect(c!.n.given).toBe("Ada");
    expect(c!.nickname).toBe("Countess");
    expect(c!.emails.map((e) => [e.value, e.types])).toEqual([
      ["ada@example.com", ["home"]],
      ["ada@engine.example", ["work"]],
    ]);
    expect(c!.phones[0]).toEqual({
      value: "+44 20 7946 0000",
      types: ["cell"],
    });
    expect(c!.phones[1]!.label).toBe("Signal");
    expect(kindLabel(c!.phones[0]!)).toBe("Mobile");
    expect(c!.addresses[0]!.street).toBe("12 St James's Square");
    expect(c!.addresses[0]!.postalCode).toBe("SW1Y 4JH");
    expect(c!.org).toBe("Analytical Engine Ltd");
    expect(c!.birthday).toBe("1815-12-10");
    expect(c!.urls[0]!.value).toBe("https://ada.example");
    expect(c!.urls[0]!.types).toContain("homepage");
    expect(c!.note).toBe("First programmer, really.\nLine two");
    expect(c!.photo).toBe("https://lh3.googleusercontent.com/abc");
    expect(c!.categories).toEqual(["myContacts", "Friends"]);
  });

  test("an Apple Contacts export", () => {
    const [c] = parseVCards(APPLE).contacts;
    expect(c!.uid).toBe("6b3c4b1e-3f7e-4a43-9c1f-6b3e1b2c3d4e");
    expect(c!.n.prefix).toBe("Rear Admiral");
    expect(c!.n.additional).toBe("Brewster Murray");
    expect(c!.org).toBe("US Navy");
    expect(c!.department).toBe("Computing");
    expect(c!.emails[0]).toEqual({
      value: "grace@navy.example",
      types: ["other"],
      pref: true,
    });
    expect(c!.phones[0]!.pref).toBe(true);
    expect(kindLabel(c!.phones[1]!)).toBe("Work fax");
    expect(c!.addresses[0]!.locality).toBe("Arlington");
    // Apple's "no year" birthday
    expect(c!.birthday).toBe("--12-09");
    expect(c!.photo).toStartWith("data:image/jpeg;base64,/9j/4AAQ");
    expect(c!.photo).not.toContain(" ");
    // Apple-only lines are kept, with their labels
    expect(c!.extra).toContain("item2.X-ABADR:us");
    expect(c!.extra).toContain("item3.X-ABDATE;type=pref:1943-12-01");
    expect(c!.extra).toContain("item3.X-ABLabel:_$!<Anniversary>!$_");
    expect(c!.extra).toContain("X-ABShowAs:PERSON");
  });

  test("an Outlook vCard 2.1 export", () => {
    const { contacts, versions } = parseVCards(OUTLOOK);
    expect(versions).toEqual(["2.1"]);
    const [c] = contacts;
    expect(c!.name).toBe("Anders Ångström");
    expect(c!.n.family).toBe("Ångström");
    expect(c!.phones.map((p) => p.types)).toEqual([
      ["work", "voice"],
      ["cell", "voice"],
    ]);
    expect(c!.addresses[0]!.pref).toBe(true);
    expect(c!.emails[0]).toEqual({
      value: "anders@uu.example",
      types: [],
      pref: true,
    });
    expect(c!.note).toBe("Spectral lines ånd more");
    expect(c!.photo).toBe("data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD");
    expect(c!.updatedAt).toBe(Date.UTC(2026, 10, 20, 10, 10, 10));
    // The address label is dropped (Desk writes the address itself)
    expect(c!.extra.some((l) => l.startsWith("LABEL"))).toBe(false);
    expect(c!.extra).toContain("X-MS-OL-DEFAULT-POSTAL-ADDRESS:2");
  });

  test("vCard 4.0 with public keys", () => {
    const [c] = parseVCards(V4).contacts;
    expect(c!.uid).toBe("urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1");
    expect(c!.n.additional).toBe("Mathison");
    expect(c!.emails[0]!.pref).toBe(true);
    expect(c!.phones[0]).toEqual({
      value: "+44-1234-567890",
      types: ["voice", "cell"],
    });
    expect(c!.birthday).toBe("--06-23");
    expect(c!.keys).toEqual([
      { value: "data:application/pgp-keys;base64,mQINBGRhbGFu" },
      {
        value: "https://keys.example/alan.asc",
        mediaType: "application/pgp-keys",
      },
      { value: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAlan alan@laptop" },
    ]);
    expect(c!.keys.map(keyKind)).toEqual(["OpenPGP", "OpenPGP", "SSH"]);
    expect(c!.updatedAt).toBe(Date.UTC(2026, 10, 1, 9, 30));
    expect(c!.extra).toContain("IMPP;PREF=1:xmpp:alan@example.com");
  });

  test("a vCard 3.0 binary PGP key", () => {
    const [c] = parseVCards(
      crlf([
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Bob",
        "KEY;TYPE=PGP;ENCODING=b:mQINBGRh",
        " Ym9i",
        "END:VCARD",
      ]),
    ).contacts;
    expect(c!.keys).toEqual([
      { value: "data:application/pgp-keys;base64,mQINBGRhYm9i" },
    ]);
  });

  test("several cards, LF line endings, a BOM and a name only in N", () => {
    const text =
      "﻿BEGIN:VCARD\nVERSION:3.0\nN:Doe;Jane;;;\nEND:VCARD\nBEGIN:VCARD\nVERSION:4.0\nFN:Bob\nEND:VCARD\n";
    const { contacts, versions } = parseVCards(text);
    expect(contacts.map((c) => c.name)).toEqual(["Jane Doe", "Bob"]);
    expect(versions).toEqual(["3.0", "4.0"]);
  });

  test("a contact with only a company or an email has a display name", () => {
    const [a, b] = parseVCards(
      crlf([
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:",
        "ORG:Acme",
        "END:VCARD",
        "BEGIN:VCARD",
        "VERSION:3.0",
        "EMAIL:x@y.example",
        "END:VCARD",
      ]),
    ).contacts;
    expect(displayName(a!)).toBe("Acme");
    expect(displayName(b!)).toBe("x@y.example");
  });

  test("birthdays", () => {
    expect(normaliseBirthday("19850412")).toBe("1985-04-12");
    expect(normaliseBirthday("1985-04-12T00:00:00Z")).toBe("1985-04-12");
    expect(normaliseBirthday("--0412")).toBe("--04-12");
    expect(normaliseBirthday("--04-12")).toBe("--04-12");
    expect(normaliseBirthday("1604-04-12", "1604")).toBe("--04-12");
    expect(normaliseBirthday("circa 1800")).toBe("");
  });
});

describe("writing vCards", () => {
  test("lines are folded at 75 octets without splitting characters", () => {
    const long = `NOTE:${"é".repeat(100)}`;
    const folded = fold(long);
    for (const line of folded.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toEqual([long]);
  });

  for (const version of ["3.0", "4.0"] as const) {
    test(`vCard ${version}: every field survives a round trip`, () => {
      const source = [
        ...parseVCards(GOOGLE).contacts,
        ...parseVCards(APPLE).contacts,
        ...parseVCards(OUTLOOK).contacts,
        ...parseVCards(V4).contacts,
      ];
      const text = serializeVCards(source, { version, now: 0 });
      expect(text).toContain(`VERSION:${version}`);
      for (const line of text.split("\r\n"))
        expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
      const back = parseVCards(text).contacts;
      expect(back).toHaveLength(source.length);
      back.forEach((c, i) => {
        const s = source[i]!;
        expect(c.name).toBe(s.name);
        expect(c.n).toEqual(s.n);
        expect(c.nickname).toBe(s.nickname);
        expect(c.org).toBe(s.org);
        expect(c.department).toBe(s.department);
        expect(c.title).toBe(s.title);
        expect(c.emails).toEqual(s.emails);
        expect(c.phones).toEqual(s.phones);
        expect(c.addresses).toEqual(s.addresses);
        expect(c.urls).toEqual(s.urls);
        expect(c.birthday).toBe(s.birthday);
        expect(c.note).toBe(s.note);
        expect(c.photo).toBe(s.photo);
        expect(c.keys).toEqual(s.keys);
        expect(c.categories).toEqual(s.categories);
        expect(c.uid).toBe(s.uid);
        expect(c.extra).toEqual(s.extra);
      });
    });
  }

  test("vCard 3.0 writes keys the way 3.0 readers expect", () => {
    const [c] = parseVCards(V4).contacts;
    const text = serializeVCards([
      {
        ...c!,
        keys: [...c!.keys, { value: "age1abc", label: "age", pref: true }],
      },
    ]);
    const lines = text.split("\r\n");
    expect(lines).toContain("KEY;ENCODING=b;TYPE=PGP:mQINBGRhbGFu");
    expect(lines).toContain(
      "KEY;VALUE=uri;TYPE=application/pgp-keys:https://keys.example/alan.asc",
    );
    expect(lines.some((l) => l.startsWith("KEY;VALUE=text:ssh-ed25519"))).toBe(
      true,
    );
    expect(lines).toContain("item1.KEY;VALUE=text;TYPE=pref:age1abc");
    expect(lines).toContain("item1.X-ABLabel:age");
    // Google wants INTERNET on emails
    expect(lines).toContain(
      "EMAIL;TYPE=INTERNET,WORK,pref:alan@bletchley.example",
    );
  });

  test("vCard 4.0 writes keys as URIs or text", () => {
    const [c] = parseVCards(V4).contacts;
    const lines = serializeVCards([c!], { version: "4.0" }).split("\r\n");
    expect(lines).toContain(
      "KEY:data:application/pgp-keys;base64,mQINBGRhbGFu",
    );
    expect(lines).toContain(
      "KEY;MEDIATYPE=application/pgp-keys:https://keys.example/alan.asc",
    );
    expect(lines).toContain("BDAY:--0623");
  });

  test("a multi-line armored key survives as text", () => {
    const armored =
      "-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nmQINBGRh, with; odd chars\n-----END PGP PUBLIC KEY BLOCK-----";
    for (const version of ["3.0", "4.0"] as const) {
      const [c] = parseVCards(
        serializeVCards(
          [{ ...parseVCards(V4).contacts[0]!, keys: [{ value: armored }] }],
          { version },
        ),
      ).contacts;
      expect(c!.keys).toEqual([{ value: armored }]);
      expect(keyKind(c!.keys[0]!)).toBe("OpenPGP");
    }
  });
});
