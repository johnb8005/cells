import type { ExpoConfig } from "expo/config";

// CI sets these for release builds (see .github/workflows/android.yml):
// DESK_VERSION is the release tag without its "v" (1.4.2) and ANDROID_VERSION_CODE
// a number that grows with every release. Local builds fall back to 0.0.0 / 1.
const version = process.env.DESK_VERSION || "0.0.0";
const versionCode = Number(process.env.ANDROID_VERSION_CODE) || 1;

const config: ExpoConfig = {
  name: "Desk",
  slug: "desk",
  // Android only for now
  platforms: ["android"],
  version,
  orientation: "portrait",
  // desk://open brings the app back after signing in to ZK Store in the browser
  scheme: "desk",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  android: {
    package: "com.johnb8005.desk",
    versionCode,
    adaptiveIcon: {
      backgroundColor: "#E6F4FE",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
    // Kept out even if a library adds it: with CAMERA declared,
    // react-native-webview won't open the camera app from a file input
    // (Drawers' Scan document; see plugins/withCameraCapture.js)
    blockedPermissions: ["android.permission.CAMERA"],
  },
  plugins: [
    // The apps are served from the APK on http://127.0.0.1 (modules/desk-server)
    "./plugins/withLocalhostCleartext",
    // Local notifications only (notifications/): no push service, so no
    // google-services.json. The icon is the white Desk mark Android tints.
    [
      "expo-notifications",
      { icon: "./assets/android-icon-monochrome.png", color: "#0A6CDF" },
    ],
    // The R8 rules WorkManager needs in release builds (the background mail
    // check, modules/desk-mail-watch)
    "./plugins/withWorkManagerKeepRules",
    // The camera app opens from file inputs with capture (Drawers' Scan
    // document): the <queries> entry Android 11+ needs to see it
    "./plugins/withCameraCapture",
    // Desk in Android's "Open with" and Share menus for PDFs, which open
    // in Reader (modules/desk-server)
    "./plugins/withOpenFiles",
  ],
  extra: {
    // Development only: in Expo Go, which can't run the bundled server, open the
    // Desk web apps from this address instead (such as a local `bun run dev`).
    deskUrl: process.env.DESK_URL ?? "",
    // Pull request builds: the emulator test inspects the WebView over DevTools
    webviewDebug: process.env.DESK_WEBVIEW_DEBUG === "1",
  },
};

export default config;
