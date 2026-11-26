import { beforeEach, describe, expect, test } from "bun:test";
import { ZkLibrary } from "@desk/zk/zkLibrary";
import { memoryCacheStore } from "@desk/zk/zkCache";
import type { ZkSession } from "@desk/zk/zkSession";
import { contains, memoryStorage, zkTestbed } from "../../../test/zkTestbed";
import { CalendarStore } from "../calendarStore";
import { CALENDAR_LIBRARY, calendarVault } from "../vault";

const bed = zkTestbed();
beforeEach(() => bed.reset());

/** Calendar on one device: its own store, signed in to a vault. */
function calendarOn(session: ZkSession) {
  const store = new CalendarStore(memoryStorage());
  const cacheStore = memoryCacheStore();
  const vault = calendarVault(store, {
    library: () => {
      const key = session.getUserKey();
      return key
        ? new ZkLibrary(key, CALENDAR_LIBRARY, {
            cacheStore,
            storage: memoryStorage(),
          })
        : null;
    },
    storage: memoryStorage(),
    delay: 0,
  });
  return { store, vault };
}

const lunch = {
  title: "Secret lunch with Sam",
  allDay: false,
  start: Date.UTC(2026, 10, 24, 17, 30),
  end: Date.UTC(2026, 10, 24, 18, 30),
  location: "Café",
  notes: "",
  tzid: "America/New_York",
};

describe("Calendar in the vault", () => {
  test("a locked vault loads nothing", async () => {
    const { vault } = calendarOn(bed.device());
    expect(await vault.load()).toBe("locked");
  });

  test("events reach another device signed in to the same vault, encrypted", async () => {
    const laptop = bed.device();
    const phrase = await laptop.create();
    const a = calendarOn(laptop);
    expect(await a.vault.load()).toBe("created");
    expect(a.vault.sync.getState().status).toBe("saved");

    a.store.create(lunch);
    // The change goes out after the (zero) delay
    await new Promise((r) => setTimeout(r, 20));
    await a.vault.sync.saveNow();
    expect(a.vault.sync.getState().status).toBe("saved");

    // Nothing on the server is readable
    for (const blob of bed.server.allBytes())
      expect(contains(blob, "Secret lunch")).toBe(false);

    const phone = bed.device();
    await phone.unlock(phrase);
    const b = calendarOn(phone);
    expect(await b.vault.load()).toBe("loaded");
    const [event] = b.store.list();
    expect(event!.title).toBe("Secret lunch with Sam");
    expect(event!.start).toBe(lunch.start);
    expect(event!.tzid).toBe("America/New_York");

    // And back: deleting on the phone removes it on the laptop
    b.store.delete(event!.id);
    await b.vault.sync.saveNow();
    expect(await a.vault.load()).toBe("loaded");
    expect(a.store.list()).toHaveLength(0);
  });
});
