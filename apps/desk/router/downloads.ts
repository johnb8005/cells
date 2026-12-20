// Where to get the native Desk apps, and which one fits the visitor's device.
//
// Every release tag gets the Android APK (android.yml) and the desktop
// installers (ci.yml: the Ubuntu .deb, the macOS .dmg and the Windows setup
// .exe) attached to its GitHub release, named after the tag. A production
// build knows its own tag (APP_RELEASE), so it links straight to the files of
// that release; a dev build links to the latest release page instead.
// iOS has no build yet: that entry is a placeholder.

export type Platform = "android" | "ios" | "linux" | "macos" | "windows";

export interface Download {
  platform: Platform;
  /** Operating system name, as shown to visitors */
  os: string;
  /** What you get, e.g. "Android APK" */
  label: string;
  /** File type or store, shown in small print */
  detail: string;
  kind: "mobile" | "desktop";
  /** Download address, or null while there is no build (placeholder) */
  href: string | null;
}

export const RELEASES_URL = "https://github.com/johnb8005/cells/releases";

const isTag = (tag: string) => /^v\d+\.\d+\.\d+$/.test(tag);

export function downloadsFor(release: string): Download[] {
  const tag = isTag(release) ? release : null;
  const file = (name: string) =>
    tag ? `${RELEASES_URL}/download/${tag}/${name}` : `${RELEASES_URL}/latest`;
  const version = tag?.slice(1);

  return [
    {
      platform: "android",
      os: "Android",
      label: "Android app",
      detail: "APK",
      kind: "mobile",
      href: file(`desk-${tag}.apk`),
    },
    {
      platform: "ios",
      os: "iOS",
      label: "iPhone & iPad",
      detail: "App Store",
      kind: "mobile",
      href: null,
    },
    {
      platform: "linux",
      os: "Linux",
      label: "Desktop app",
      detail: "Ubuntu / Debian .deb",
      kind: "desktop",
      href: file(`Desk_${version}_amd64.deb`),
    },
    {
      platform: "macos",
      os: "macOS",
      label: "Desktop app",
      detail: ".dmg, Apple silicon and Intel",
      kind: "desktop",
      href: file(`Desk_${version}_universal.dmg`),
    },
    {
      platform: "windows",
      os: "Windows",
      label: "Desktop app",
      detail: ".exe installer",
      kind: "desktop",
      href: file(`Desk_${version}_x64-setup.exe`),
    },
  ];
}

interface NavigatorLike {
  userAgent: string;
  maxTouchPoints?: number;
  userAgentData?: { platform?: string; mobile?: boolean };
}

/** The visitor's operating system, from the user agent; null when unknown */
export function detectPlatform(nav: NavigatorLike): Platform | null {
  const ua = nav.userAgent;
  const hint = nav.userAgentData?.platform?.toLowerCase() ?? "";

  if (/android/i.test(ua) || hint === "android") return "android";
  if (/iphone|ipad|ipod/i.test(ua) || hint === "ios") return "ios";
  // iPadOS reports itself as a Mac; only the touch screen gives it away
  if (/macintosh/i.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return "ios";
  if (/windows/i.test(ua) || hint === "windows") return "windows";
  if (/mac os x|macintosh/i.test(ua) || hint === "macos") return "macos";
  if (/cros/i.test(ua) || hint === "chrome os") return null;
  if (/linux|x11/i.test(ua) || hint === "linux") return "linux";
  return null;
}
