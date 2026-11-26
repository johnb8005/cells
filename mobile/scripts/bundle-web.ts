// Builds the Desk web apps (the same self-contained bundle as the desktop app:
// WASM included, no service worker) and copies it into the desk-server module's
// assets, so the APK carries every app and needs no web host.
//
//   bun scripts/bundle-web.ts      (run by `bun run build:apk`)
import { $ } from "bun";
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";

const mobile = new URL("..", import.meta.url).pathname;
const root = join(mobile, "..");
const dest = join(mobile, "modules/desk-server/android/src/main/assets/desk");

await $`bun run build:desktop`.cwd(root);
await rm(dest, { recursive: true, force: true });
await cp(join(root, "dist-desktop"), dest, { recursive: true });
console.log(`Copied the web build into ${dest}`);
