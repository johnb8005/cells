import { useEffect, useRef, useState, type ComponentRef } from "react";
import {
  BackHandler,
  Image,
  Linking,
  Platform,
  Share,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import {
  clearLastNotificationResponse,
  useLastNotificationResponse,
} from "expo-notifications";

import { shellUrl } from "./apps";
import { shareDownload, startDeskServer } from "./modules/desk-server";
import { handleNotificationMessage, pathOf } from "./notifications/bridge";

// Development fallback for Expo Go, which has no bundled server
const DEV_DESK_URL: string = Constants.expoConfig?.extra?.deskUrl ?? "";
const VERSION = Constants.expoConfig?.version ?? "0.0.0";
// Test builds only (DESK_WEBVIEW_DEBUG=1): lets the emulator test inspect the WebView
const WEBVIEW_DEBUG = Constants.expoConfig?.extra?.webviewDebug === true;
// Set before the page loads. __DESK_ANDROID__ is what the pages check for
// "in the phone app" (sign-in through the browser, notifications, saving
// files through the local server), on iOS too; __DESK_IOS__ marks where iOS
// differs (a saved file opens the share sheet: there is no Downloads).
const INJECTED = `window.__DESK_ANDROID__ = true; window.__DESK_IOS__ = ${Platform.OS === "ios"}; true;`;

// The app is one web view on the Desk shell: its new tab page lists the apps,
// each app opens in a tab and the bottom bar switches between them. Every
// tab is in the same page session, so connecting the vault in one connects
// them all. "Keep unlocked" is on by default here, so the key is in the web
// view's localStorage and survives Android closing the app in the
// background; Desk renews its ZK Store session with it (zkSession.ts).
export default function App() {
  // The apps ship inside the APK and are served from the phone itself
  const [deskUrl, setDeskUrl] = useState("");
  const [serverError, setServerError] = useState("");
  useEffect(() => {
    startDeskServer()
      .then((url) => {
        if (url ?? DEV_DESK_URL) setDeskUrl(url ?? DEV_DESK_URL);
        else setServerError("this build has no bundled apps (set DESK_URL)");
      })
      .catch((e: unknown) => {
        setServerError(e instanceof Error ? e.message : String(e));
        setDeskUrl(DEV_DESK_URL);
      });
  }, []);
  const DESK_URL = deskUrl;
  const webview = useRef<ComponentRef<typeof WebView>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const dark = useColorScheme() === "dark";
  const colors = dark ? DARK : LIGHT;

  // Answers to the page's requests (notifications) arrive as a "desk-app" event
  const reply = (answer: Record<string, unknown>) =>
    webview.current?.injectJavaScript(
      `window.dispatchEvent(new CustomEvent("desk-app", { detail: ${JSON.stringify(answer)} })); true;`,
    );

  // A tapped notification opens its app in a tab (switching to one already
  // showing it), once the shell is up. The ones Desk shows while open come
  // through expo-notifications; the background mail check's open
  // desk://open?path=/mail
  const tapped = useLastNotificationResponse();
  const [linked, setLinked] = useState<string | null>(null);
  useEffect(() => {
    const take = (url: string | null | undefined) => {
      const path = url && pathFromLink(url);
      if (path) setLinked(path);
    };
    Linking.getInitialURL().then(take, () => {});
    const sub = Linking.addEventListener("url", (e) => take(e.url));
    return () => sub.remove();
  }, []);
  const [pageLoaded, setPageLoaded] = useState(false);
  useEffect(() => {
    if (!linked || !pageLoaded) return;
    webview.current?.injectJavaScript(openInShell(linked));
    setLinked(null);
  }, [linked, pageLoaded]);
  useEffect(() => {
    const path = pathOf(tapped ?? null);
    if (!path || !pageLoaded) return;
    webview.current?.injectJavaScript(openInShell(path));
    clearLastNotificationResponse();
  }, [tapped, pageLoaded]);

  // Android back goes back in the open tab before leaving the app
  useEffect(() => {
    if (!canGoBack) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      webview.current?.goBack();
      return true;
    });
    return () => sub.remove();
  }, [canGoBack]);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={[styles.screen, { backgroundColor: colors.background }]}
      >
        <StatusBar style={dark ? "light" : "dark"} />
        {DESK_URL ? (
          <WebView
            ref={webview}
            source={{ uri: shellUrl(DESK_URL) }}
            // Tells Desk it runs in the app, so "Continue with ZK Store"
            // signs in through the phone's browser (no passkeys in here).
            // The tabs borrow it from the shell page.
            injectedJavaScriptBeforeContentLoaded={INJECTED}
            // Desk asks to open a page in the phone's browser (ZK Store sign-in)
            onMessage={(event) => {
              try {
                // Only Desk's own pages talk to the app
                if (!event.nativeEvent.url.startsWith(DESK_URL)) return;
                const msg = JSON.parse(event.nativeEvent.data);
                if (msg?.type === "open-url" && /^https?:\/\//.test(msg.url))
                  Linking.openURL(msg.url).catch(() => {});
                // iOS: a file a page saved (packages/platform/saveFile.ts)
                else if (
                  msg?.type === "share-file" &&
                  typeof msg.path === "string" &&
                  msg.path.startsWith("/download/")
                )
                  shareDownload(msg.path).catch(() => {});
                // A share link to send: the phone's share sheet (WhatsApp…)
                else if (msg?.type === "share" && /^https:\/\//.test(msg.url))
                  Share.share({
                    title: String(msg.title ?? ""),
                    message: [msg.text, msg.url].filter(Boolean).join("\n"),
                  }).catch(() => {});
                else if (msg && typeof msg === "object")
                  handleNotificationMessage(msg, reply);
              } catch {
                // Not for us
              }
            }}
            // Pages outside the bundled apps (ZK Store's sign-in, links)
            // open in the phone's browser instead of in here
            onShouldStartLoadWithRequest={(request) => {
              if (request.url.startsWith(DESK_URL)) return true;
              if (/^(about|blob|data):/.test(request.url)) return true;
              Linking.openURL(request.url).catch(() => {});
              return false;
            }}
            onNavigationStateChange={(nav) => setCanGoBack(nav.canGoBack)}
            onLoadEnd={() => setPageLoaded(true)}
            // iOS may end the web view's process while Desk is in the
            // background; reload rather than show a blank screen
            onContentProcessDidTerminate={() => webview.current?.reload()}
            // iOS: swipe from the edge to go back in the open tab
            allowsBackForwardNavigationGestures
            style={styles.web}
            webviewDebuggingEnabled={WEBVIEW_DEBUG}
            domStorageEnabled
            javaScriptEnabled
          />
        ) : (
          <View style={styles.splash}>
            <Image source={require("./assets/icon.png")} style={styles.logo} />
            <Text style={[styles.title, { color: colors.text }]}>Desk</Text>
            <Text style={[styles.note, { color: colors.muted }]}>
              {serverError
                ? `The apps could not start: ${serverError}`
                : `Starting… (version ${VERSION})`}
            </Text>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** The Desk route of a desk://open?path=… link, if it has one. */
function pathFromLink(url: string): string | null {
  const m = /^desk:\/\/open\?(?:.*&)?path=([^&#]+)/.exec(url);
  if (!m) return null;
  const path = decodeURIComponent(m[1]!);
  return path.startsWith("/") && !path.startsWith("//") ? path : null;
}

/**
 * Script that opens `path` in a shell tab (switching to one showing that
 * app; a link with a #hash, such as a share link, gets a tab of its own so
 * the app reads it), once the shell is up.
 */
function openInShell(path: string): string {
  const focusApp = !path.includes("#");
  return `(function open(tries) {
    var shell = window.__deskShell;
    if (shell) shell.open(${JSON.stringify(path)}, { focusApp: ${focusApp} });
    else if (tries > 0) setTimeout(function () { open(tries - 1); }, 250);
  })(40); true;`;
}

const LIGHT = {
  background: "#ffffff",
  text: "#171717",
  muted: "#525252",
};
const DARK = {
  background: "#0a0a0a",
  text: "#fafafa",
  muted: "#a3a3a3",
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  web: { flex: 1 },
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
  },
  logo: { width: 72, height: 72, borderRadius: 18 },
  title: { fontSize: 28, fontWeight: "700" },
  note: { fontSize: 13, textAlign: "center" },
});
