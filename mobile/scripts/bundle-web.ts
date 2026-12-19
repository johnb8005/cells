// Builds the Desk web apps (the same self-contained bundle as the desktop app:
// WASM included, no service worker) and copies it into the desk-server
// module, so the app carries every app and needs no web host: Android's
// assets for the APK, the pod's desk/ folder for iOS.
//
//   bun scripts/bundle-web.ts           (both; run by build:apk and build:ios)
//   bun scripts/bundle-web.ts android   (or ios: only that one)
import { $ } from "bun";
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";

const mobile = new URL("..", import.meta.url).pathname;
const root = join(mobile, "..");
const server = join(mobile, "modules/desk-server");
const DESTS = {
  android: join(server, "android/src/main/assets/desk"),
  ios: join(server, "ios/desk-web"),
};
const only = process.argv[2] as keyof typeof DESTS | undefined;
if (only && !(only in DESTS)) throw new Error(`Unknown platform ${only}`);

await $`bun run build:desktop`.cwd(root);
for (const [platform, dest] of Object.entries(DESTS)) {
  if (only && platform !== only) continue;
  await rm(dest, { recursive: true, force: true });
  await cp(join(root, "dist-desktop"), dest, { recursive: true });
  console.log(`Copied the web build into ${dest}`);
}
