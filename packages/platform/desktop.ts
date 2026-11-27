// The desktop app (Tauri, see src-tauri/) loads the same bundle as the web
// build, from its own origin. Tauri injects __TAURI_INTERNALS__ before any
// page script runs, so this is settled by the time modules evaluate. A tab of
// the Desk shell (an iframe) borrows the shell page's.
import { inheritShellGlobals } from "./shellHost";

inheritShellGlobals();

export const IS_DESKTOP =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
