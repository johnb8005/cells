// Saves a file the page made (a Drawers file, an export) to the device.
//
// Browsers take a link to a blob: URL with a `download` name. The Android
// app's web view doesn't: it hands downloads to Android's DownloadManager,
// which only fetches http(s) addresses, so the link did nothing there. In the
// app the bytes go to its local server first (mobile/modules/desk-server),
// and the link points at the address it gives them: DownloadManager saves
// that to Downloads and says so in the notification shade. iOS has no
// Downloads: there the app opens the share sheet for that address instead
// (Save to Files, AirDrop, Mail…).
import { inAndroidApp, inIosApp, tellApp } from "./appNotifications";

/** Saves `blob` as `name` (in Downloads, or wherever the browser asks). */
export async function saveBlob(blob: Blob, name: string): Promise<void> {
  if (inAndroidApp()) {
    try {
      const path = await handToApp(blob, name);
      if (inIosApp()) tellApp({ type: "share-file", path });
      else clickDownload(path, name);
      return;
    } catch {
      // No local server (Expo Go during development): try the browser's way
    }
  }
  const url = URL.createObjectURL(blob);
  clickDownload(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The address the app's server keeps `blob` at for a few minutes. */
export async function handToApp(
  blob: Blob,
  name = "download",
): Promise<string> {
  const res = await fetch("/download", {
    method: "POST",
    headers: {
      "X-Desk-Download": "1",
      "Content-Type": blob.type || "application/octet-stream",
    },
    body: blob,
  });
  if (!res.ok)
    throw new Error(`The app couldn't take the file (${res.status})`);
  const id = (await res.text()).trim();
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error("Unexpected answer");
  return `/download/${id}/${encodeURIComponent(name)}`;
}

function clickDownload(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
