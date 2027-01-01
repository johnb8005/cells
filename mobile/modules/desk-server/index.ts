import { requireOptionalNativeModule, type EventSubscription } from "expo";

// The Desk web build ships inside the APK (assets/desk/, copied there by
// scripts/bundle-web.ts) and a small server in the app serves it on
// 127.0.0.1. Missing in Expo Go, which has no custom native code.

/** A file another app opened with Desk, copied where the page can read it. */
export interface OpenedFile {
  id: string;
  name: string;
  type: string;
}

interface DeskServerModule {
  start(): Promise<string>;
  takeOpenedFile(): Promise<OpenedFile | null>;
  addListener(
    event: "onOpenFile",
    listener: (file: OpenedFile) => void,
  ): EventSubscription;
}

const native = requireOptionalNativeModule<DeskServerModule>("DeskServer");

// Starts the server (once) and resolves to its address, such as
// http://127.0.0.1:8735. Null when the native module isn't in this build.
export async function startDeskServer(): Promise<string | null> {
  return native ? native.start() : null;
}

/**
 * Calls `onFile` with each PDF other apps open with Desk ("Open with",
 * Share): the one Desk was started with, then each one while it runs.
 * Returns a function that stops listening.
 */
export function onOpenedFiles(onFile: (file: OpenedFile) => void): () => void {
  if (!native) return () => {};
  const sub = native.addListener("onOpenFile", onFile);
  native.takeOpenedFile().then(
    (file) => file && onFile(file),
    () => {},
  );
  return () => sub.remove();
}
