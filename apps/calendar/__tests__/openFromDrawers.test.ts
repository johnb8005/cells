import { beforeEach, describe, expect, test } from "bun:test";
import { ZkLibrary } from "@desk/zk/zkLibrary";
import { memoryCacheStore } from "@desk/zk/zkCache";
import { memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import {
  OpenFileError,
  fileFromAddress,
  readFileToImport,
  withoutFile,
} from "../openFromDrawers";
import { CALENDAR_DOC_ID, CALENDAR_LIBRARY } from "../vault";
import { parseIcs } from "../ics";

const bed = zkTestbed();
beforeEach(() => bed.reset());

const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:dentist-1",
  "DTSTART:20261210T150000Z",
  "DTEND:20261210T160000Z",
  "SUMMARY:Dentist",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("the file Drawers asks for", () => {
  test("is read from the address", () => {
    expect(fileFromAddress("?drawersFile=f1")).toEqual({
      from: "drawers",
      id: "f1",
    });
    expect(fileFromAddress("?vaultFile=v1")).toEqual({
      from: "vault",
      id: "v1",
    });
    expect(fileFromAddress("")).toBeNull();
  });
  test("is taken off the address, so a reload doesn't import it again", () => {
    expect(withoutFile("http://x/calendar?vaultFile=v1&a=b")).toBe(
      "http://x/calendar?a=b",
    );
    expect(withoutFile("http://x/calendar?drawersFile=f1")).toBe(
      "http://x/calendar",
    );
  });
});

describe("opening a vault .ics in Calendar", () => {
  async function library() {
    const laptop = bed.device();
    await laptop.create();
    const lib = new ZkLibrary(laptop.getUserKey()!, CALENDAR_LIBRARY, {
      cacheStore: memoryCacheStore(),
      storage: memoryStorage(),
    });
    return lib;
  }

  test("an .ics someone put in Drawers is imported", async () => {
    const lib = await library();
    const doc = await lib.save({
      docId: "trip",
      name: "Trip.ics",
      data: new Blob([ICS]),
    });
    const file = await readFileToImport(
      { from: "vault", id: doc.id },
      () => lib,
    );
    expect(file!.name).toBe("Trip.ics");
    expect(parseIcs(await file!.text()).events[0]!.title).toBe("Dentist");
  });

  test("the calendar's own file just opens the calendar", async () => {
    const lib = await library();
    const doc = await lib.save({
      docId: CALENDAR_DOC_ID,
      name: "Calendar.ics",
      data: new Blob([ICS]),
    });
    expect(
      await readFileToImport({ from: "vault", id: doc.id }, () => lib),
    ).toBeNull();
  });

  test("a file that isn't there says so", async () => {
    const lib = await library();
    await expect(
      readFileToImport({ from: "vault", id: "gone" }, () => lib),
    ).rejects.toBeInstanceOf(OpenFileError);
  });
});
