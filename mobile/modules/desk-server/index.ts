import { requireOptionalNativeModule } from "expo";

// The Desk web build ships inside the app (Android: assets/desk/, iOS: the
// pod's desk-web/ folder, both copied there by scripts/bundle-web.ts) and a small
// server in the app serves it on 127.0.0.1. Missing in Expo Go, which has no
// custom native code.
interface DeskServerModule {
  start(): Promise<string>;
  /** iOS only: the share sheet for a /download/<id>/<name> a page handed over. */
  share?(route: string): Promise<void>;
}

const native = requireOptionalNativeModule<DeskServerModule>("DeskServer");

// Starts the server (once) and resolves to its address, such as
// http://127.0.0.1:8735. Null when the native module isn't in this build.
export async function startDeskServer(): Promise<string | null> {
  return native ? native.start() : null;
}

/** iOS: offers a file a page handed to the server (Save to Files, AirDrop…). */
export async function shareDownload(route: string): Promise<void> {
  if (!native?.share) throw new Error("This build can't share files");
  await native.share(route);
}
