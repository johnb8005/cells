import { requireOptionalNativeModule } from "expo";

// The Desk web build ships inside the APK (assets/desk/, copied there by
// scripts/bundle-web.ts) and a small server in the app serves it on
// 127.0.0.1. Missing in Expo Go, which has no custom native code.
interface DeskServerModule {
  start(): Promise<string>;
}

const native = requireOptionalNativeModule<DeskServerModule>("DeskServer");

// Starts the server (once) and resolves to its address, such as
// http://127.0.0.1:8735. Null when the native module isn't in this build.
export async function startDeskServer(): Promise<string | null> {
  return native ? native.start() : null;
}
