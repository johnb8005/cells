import { useEffect, useState } from "react";
import {
  BackHandler,
  Linking,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import Constants from "expo-constants";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import { APPS, appUrl, type DeskApp } from "./apps";
import { startDeskServer } from "./modules/desk-server";

// Development fallback for Expo Go, which has no bundled server
const DEV_DESK_URL: string = Constants.expoConfig?.extra?.deskUrl ?? "";
const VERSION = Constants.expoConfig?.version ?? "0.0.0";
// Test builds only (DESK_WEBVIEW_DEBUG=1): lets the emulator test inspect the WebView
const WEBVIEW_DEBUG = Constants.expoConfig?.extra?.webviewDebug === true;

export default function App() {
  const [open, setOpen] = useState<DeskApp | null>(null);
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
  const dark = useColorScheme() === "dark";
  const colors = dark ? DARK : LIGHT;

  // Android back button closes the open app before leaving
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setOpen(null);
      return true;
    });
    return () => sub.remove();
  }, [open]);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={[styles.screen, { backgroundColor: colors.background }]}
      >
        <StatusBar style={dark ? "light" : "dark"} />
        {open && DESK_URL ? (
          <WebView
            source={{ uri: appUrl(DESK_URL, open) }}
            // Tells Desk it runs in the app, so "Continue with ZK Store"
            // signs in through the phone's browser (no passkeys in here)
            injectedJavaScriptBeforeContentLoaded="window.__DESK_ANDROID__ = true; true;"
            // Pages outside the bundled apps (ZK Store's sign-in, links)
            // open in the phone's browser instead of in here
            // Desk asks to open a page in the phone's browser (ZK Store sign-in)
            onMessage={(event) => {
              try {
                const msg = JSON.parse(event.nativeEvent.data);
                if (msg?.type === "open-url" && /^https?:\/\//.test(msg.url))
                  Linking.openURL(msg.url).catch(() => {});
              } catch {
                // Not for us
              }
            }}
            onShouldStartLoadWithRequest={(request) => {
              if (request.url.startsWith(DESK_URL)) return true;
              if (/^(about|blob|data):/.test(request.url)) return true;
              Linking.openURL(request.url).catch(() => {});
              return false;
            }}
            style={styles.web}
            webviewDebuggingEnabled={WEBVIEW_DEBUG}
            domStorageEnabled
            javaScriptEnabled
          />
        ) : (
          // Scrolls: with nine apps the list is taller than most phone screens
          <ScrollView contentContainerStyle={styles.home}>
            <View style={styles.brand}>
              <Image
                source={require("./assets/icon.png")}
                style={styles.logo}
              />
              <Text style={[styles.title, { color: colors.text }]}>Desk</Text>
            </View>
            <Text style={[styles.subtitle, { color: colors.muted }]}>
              Version {VERSION}
            </Text>
            {APPS.map((app) => (
              <Pressable
                key={app.path}
                accessibilityRole="button"
                disabled={!DESK_URL}
                onPress={() => setOpen(app)}
                style={({ pressed }) => [
                  styles.card,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: !DESK_URL ? 0.5 : pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {app.name}
                </Text>
                <Text style={[styles.cardText, { color: colors.muted }]}>
                  {app.description}
                </Text>
              </Pressable>
            ))}
            {!DESK_URL && (
              <Text style={[styles.note, { color: colors.muted }]}>
                {serverError
                  ? `The apps could not start: ${serverError}`
                  : "Starting the apps..."}
              </Text>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const LIGHT = {
  background: "#ffffff",
  card: "#f5f5f5",
  border: "#e5e5e5",
  text: "#171717",
  muted: "#525252",
};
const DARK = {
  background: "#0a0a0a",
  card: "#171717",
  border: "#262626",
  text: "#fafafa",
  muted: "#a3a3a3",
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  web: { flex: 1 },
  home: { padding: 24, gap: 12 },
  brand: { flexDirection: "row", alignItems: "center", gap: 12 },
  logo: { width: 40, height: 40, borderRadius: 10 },
  title: { fontSize: 32, fontWeight: "700" },
  subtitle: { fontSize: 14, marginBottom: 12 },
  card: { padding: 16, borderRadius: 12, borderWidth: 1 },
  cardTitle: { fontSize: 18, fontWeight: "600" },
  cardText: { fontSize: 14, marginTop: 4 },
  note: { fontSize: 13, marginTop: 12 },
});
