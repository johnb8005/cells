// Calendar needs the vault: unlike Cells and Letter, it doesn't work without
// one. The whole calendar is one end-to-end encrypted file in the vault,
// Calendar/Calendar.ics, so any device signed in to the same vault sees the
// same events, and the file is a normal .ics that Drawers can download.
//
// Changes go to the vault a moment after they're made (VaultDocSync); while
// it's offline they wait on this device and go out when it's back.
import { VaultDocSync } from "@desk/zk/zkDocSync";
import {
  sessionLibrary,
  type LibraryOptions,
  type ZkLibrary,
} from "@desk/zk/zkLibrary";
import { zkSession } from "@desk/zk/zkSession";
import { calendarStore, type CalendarStore } from "./calendarStore";
import { parseIcs, serializeIcs } from "./ics";

/** The calendar's id in the vault, the same on every device. */
export const CALENDAR_DOC_ID = "desk-calendar";
export const CALENDAR_FILE_NAME = "Calendar.ics";

export const CALENDAR_LIBRARY: LibraryOptions = {
  folderName: "Calendar",
  extensions: [".ics"],
};

export type LoadResult = "loaded" | "created" | "kept-local" | "locked";

export interface CalendarVault {
  sync: VaultDocSync;
  /**
   * Read the calendar from the vault after unlocking. Changes made on this
   * device that haven't reached the vault yet win (they're sent now);
   * otherwise the vault's copy replaces what's on screen. A vault with no
   * calendar yet gets one, with whatever is on this device.
   */
  load(): Promise<LoadResult>;
}

export function calendarVault(
  store: CalendarStore,
  options: {
    /** Defaults to the shared vault session. */
    library?: () => ZkLibrary | null;
    storage?: Storage | null;
    delay?: number;
  } = {},
): CalendarVault {
  const library = options.library ?? (() => sessionLibrary(CALENDAR_LIBRARY));
  const sync = new VaultDocSync({
    app: "calendar",
    ...CALENDAR_LIBRARY,
    docId: () => CALENDAR_DOC_ID,
    serialize: async () => ({
      name: CALENDAR_FILE_NAME,
      data: new Blob([serializeIcs(store.list(), { name: "Desk Calendar" })], {
        type: "text/calendar;charset=utf-8",
      }),
    }),
    delay: options.delay ?? 1200,
    library: options.library,
    storage: options.storage,
  });

  // Every edit or import goes to the vault; reading the vault copy in doesn't
  store.subscribe((source) => {
    if (source === "user") sync.changed();
  });

  async function load(): Promise<LoadResult> {
    const lib = library();
    if (!lib) return "locked";
    const state = sync.getState();
    if (state.status === "pending" || state.status === "error") {
      sync.resume();
      return "kept-local";
    }
    const docs = await lib.list();
    const doc = docs.find((d) => d.docId === CALENDAR_DOC_ID);
    if (!doc) {
      if (lib.isOffline()) return "kept-local";
      await sync.saveNow();
      return "created";
    }
    const opened = await lib.open(doc.id);
    if (!opened) return "kept-local";
    store.replaceAll(parseIcs(new TextDecoder().decode(opened.data)).events);
    sync.opened(opened.doc);
    return "loaded";
  }

  return { sync, load };
}

const vault = calendarVault(calendarStore);
export const calendarSync = vault.sync;
export const loadFromVault = vault.load;

/** Unlock with a key kept on this device, or finish signing in on ZK Store. */
export function reconnect(): Promise<boolean> {
  if (zkSession.hasSignInAnswer() || zkSession.hasStoredKey())
    return zkSession.restore();
  return Promise.resolve(false);
}

// Locking the vault takes the calendar off this device, unless changes are
// still waiting to reach the vault (they go out at the next unlock).
let wasUnlocked = false;
zkSession.subscribe(() => {
  const { status } = zkSession.getState();
  if (status === "unlocked") wasUnlocked = true;
  else if (status === "locked" && wasUnlocked) {
    wasUnlocked = false;
    const sync = calendarSync.getState().status;
    if (sync !== "pending" && sync !== "error") calendarStore.replaceAll([]);
  }
});
