import type { ExpoConfig } from "expo/config";

// CI sets these for release builds (see .github/workflows/android.yml and
// ios.yml): DESK_VERSION is the release tag without its "v" (1.4.2), and
// ANDROID_VERSION_CODE / IOS_BUILD_NUMBER grow with every release. Local
// builds fall back to 0.0.0 / 1.
const version = process.env.DESK_VERSION || "0.0.0";
const versionCode = Number(process.env.ANDROID_VERSION_CODE) || 1;
const buildNumber = process.env.IOS_BUILD_NUMBER || "1";

const config: ExpoConfig = {
  name: "Desk",
  slug: "desk",
  platforms: ["android", "ios"],
  version,
  orientation: "portrait",
  // desk://open brings the app back after signing in to ZK Store in the browser
  scheme: "desk",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "com.johnb8005.desk",
    buildNumber,
    supportsTablet: true,
    infoPlist: {
      // The apps are served from the app itself on http://127.0.0.1
      // (modules/desk-server); every other address still needs HTTPS
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      // File inputs with capture (Drawers' Scan document) open the camera,
      // and photo fields the library: iOS asks with these words
      NSCameraUsageDescription:
        "Desk uses the camera when you scan a document or take a photo for a file.",
      NSMicrophoneUsageDescription:
        "Desk uses the microphone when you record a video for a file.",
      NSPhotoLibraryUsageDescription:
        "Desk opens your photos when you pick one to add as a file.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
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
    // google-services.json, and no push entitlement on iOS (which a free
    // Apple ID can't sign). The icon is the white Desk mark Android tints.
    [
      "expo-notifications",
      {
        icon: "./assets/android-icon-monochrome.png",
        color: "#0A6CDF",
        enableRemoteNotifications: false,
      },
    ],
    // The R8 rules WorkManager needs in release builds (the background mail
    // check, modules/desk-mail-watch)
    "./plugins/withWorkManagerKeepRules",
    // The camera app opens from file inputs with capture (Drawers' Scan
    // document): the <queries> entry Android 11+ needs to see it
    "./plugins/withCameraCapture",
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
