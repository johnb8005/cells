// Contacts needs the vault: like Calendar, it doesn't work without one. The
// whole address book is one end-to-end encrypted file in the vault,
// Contacts/Contacts.vcf, so any device signed in to the same vault sees the
// same contacts, and the file is a normal vCard 3.0 file that Drawers can
// download and Google, Apple or Outlook can import.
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
import { contactsStore, type ContactsStore } from "./contactsStore";
import { parseVCards, serializeVCards } from "./vcard";

/** The address book's id in the vault, the same on every device. */
export const CONTACTS_DOC_ID = "desk-contacts";
export const CONTACTS_FILE_NAME = "Contacts.vcf";

export const CONTACTS_LIBRARY: LibraryOptions = {
  folderName: "Contacts",
  extensions: [".vcf"],
};

export type LoadResult = "loaded" | "created" | "kept-local" | "locked";

export interface ContactsVault {
  sync: VaultDocSync;
  /**
   * Read the contacts from the vault after unlocking. Changes made on this
   * device that haven't reached the vault yet win (they're sent now);
   * otherwise the vault's copy replaces what's on screen. A vault with no
   * address book yet gets one, with whatever is on this device.
   */
  load(): Promise<LoadResult>;
}

/** Resolves once the sync isn't in the middle of a save. */
function savedOrSettled(sync: VaultDocSync): Promise<void> {
  if (sync.getState().status !== "saving") return Promise.resolve();
  return new Promise((resolve) => {
    const stop = sync.subscribe(() => {
      if (sync.getState().status === "saving") return;
      stop();
      resolve();
    });
  });
}

export function contactsVault(
  store: ContactsStore,
  options: {
    /** Defaults to the shared vault session. */
    library?: () => ZkLibrary | null;
    storage?: Storage | null;
    delay?: number;
  } = {},
): ContactsVault {
  const library = options.library ?? (() => sessionLibrary(CONTACTS_LIBRARY));
  const sync = new VaultDocSync({
    app: "contacts",
    ...CONTACTS_LIBRARY,
    docId: () => CONTACTS_DOC_ID,
    serialize: async () => ({
      name: CONTACTS_FILE_NAME,
      data: new Blob([serializeVCards(store.list())], {
        type: "text/vcard;charset=utf-8",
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
    // Changes from before a reload may be on their way to the vault right
    // now: wait for them, or the older vault copy would replace them here
    await savedOrSettled(sync);
    const state = sync.getState();
    if (state.status === "pending" || state.status === "error") {
      sync.resume();
      return "kept-local";
    }
    const docs = await lib.list();
    const doc = docs.find((d) => d.docId === CONTACTS_DOC_ID);
    if (!doc) {
      if (lib.isOffline()) return "kept-local";
      await sync.saveNow();
      return "created";
    }
    const opened = await lib.open(doc.id);
    if (!opened) return "kept-local";
    store.replaceAll(
      parseVCards(new TextDecoder().decode(opened.data)).contacts,
    );
    sync.opened(opened.doc);
    return "loaded";
  }

  return { sync, load };
}

const vault = contactsVault(contactsStore);
export const contactsSync = vault.sync;
export const loadFromVault = vault.load;

/** Unlock with a key kept on this device, or finish signing in on ZK Store. */
export function reconnect(): Promise<boolean> {
  if (zkSession.hasSignInAnswer() || zkSession.hasStoredKey())
    return zkSession.restore();
  return Promise.resolve(false);
}

// Locking the vault takes the contacts off this device, unless changes are
// still waiting to reach the vault (they go out at the next unlock).
let wasUnlocked = false;
zkSession.subscribe(() => {
  const { status } = zkSession.getState();
  if (status === "unlocked") wasUnlocked = true;
  else if (status === "locked" && wasUnlocked) {
    wasUnlocked = false;
    const sync = contactsSync.getState().status;
    if (sync !== "pending" && sync !== "error") contactsStore.replaceAll([]);
  }
});
