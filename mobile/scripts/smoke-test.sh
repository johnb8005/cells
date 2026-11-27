#!/usr/bin/env bash
# Installs the APK on a running emulator, checks that the app's bundled server
# serves every Desk app, then opens each app from the home screen and checks
# that it renders. Screenshots land in smoke/. Used by android.yml.
#   mobile/scripts/smoke-test.sh path/to/app.apk
set -uo pipefail
APK="$1"
PKG=com.johnb8005.desk
OUT=smoke
mkdir -p "$OUT"
status=0

adb install -r "$APK" || exit 1
adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 15

diagnose() {
  echo "--- top activity"; adb shell dumpsys activity top | grep -E "ACTIVITY|mResumed" | head -5
  echo "--- app process: $(adb shell pidof "$PKG" || echo none)"
  echo "--- crashes"; adb logcat -d -b crash | tail -40
  echo "--- app log"; adb logcat -d | grep -iE "ReactNative|chromium|desk|AndroidRuntime" | tail -60
}

# 1. The bundled server answers on the phone
adb forward tcp:8735 tcp:8735
for route in "" notes calendar messages contacts mail cells wasm_bg.wasm; do
  code=$(curl -s -o "$OUT/body" -w "%{http_code}" "http://127.0.0.1:8735/$route")
  if [ "$code" = 200 ]; then
    echo "PASS server /$route ($(wc -c < "$OUT/body") bytes)"
  else
    echo "FAIL server /$route answered $code"; status=1
  fi
done
rm -f "$OUT/body"

# The ZK Store sign-in handoff: the browser's return page posts the answer,
# the web view collects it once
if curl -s "http://127.0.0.1:8735/connect-return" | grep -q "connect-answer" &&
  [ "$(curl -s -o /dev/null -w "%{http_code}" -X POST --data '#zk-store:abc' http://127.0.0.1:8735/connect-answer)" = 204 ] &&
  [ "$(curl -s http://127.0.0.1:8735/connect-answer)" = "#zk-store:abc" ] &&
  [ "$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8735/connect-answer)" = 204 ]; then
  echo "PASS sign-in handoff on the app's server"
else
  echo "FAIL sign-in handoff on the app's server"; status=1
fi

# 2. Each app opens from the home screen
SIZE=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1)
W=${SIZE%x*}; H=${SIZE#*x}
echo "Screen ${W}x${H}"
dump() {
  for _ in 1 2 3; do
    if adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; then
      adb shell cat /sdcard/ui.xml; return 0
    fi
    sleep 1
  done
  return 1
}

wait_for() {
  for _ in $(seq 1 "$2"); do
    if dump | grep -q "$1"; then return 0; fi
    sleep 1
  done
  return 1
}

tap() {
  local bounds x1 y1 x2 y2
  bounds=$(dump | tr '>' '\n' | grep "text=\"$1\"" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -n "$bounds" ] || return 1
  read -r x1 y1 x2 y2 <<< "$bounds"
  adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
}

# app name on the home screen | text the app shows once open
CHECKS=(
  "Notes|No notes yet"
  "Calendar|Connect your vault to use Calendar"
  "Messages|Connect to ZK Store to use Messages"
  "Contacts|Connect your vault to use Contacts"
  "Mail|Connect your vault to use Mail"
  "Cells|Sheet1"
)

for check in "${CHECKS[@]}"; do
  name="${check%%|*}"; expect="${check#*|}"
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  if ! wait_for 'text="Desk"' 30; then
    echo "FAIL home screen did not appear"; adb exec-out screencap -p > "$OUT/home.png"
    diagnose; exit 1
  fi
  # The lower cards need a scroll on small screens
  for _ in 1 2 3 4; do
    dump | grep -q "text=\"$name\"" && break
    adb shell input swipe "$((W / 2))" "$((H * 3 / 4))" "$((W / 2))" "$((H / 4))" 300
    sleep 1
  done
  if ! tap "$name"; then
    echo "FAIL $name card not found on the home screen"; status=1; continue
  fi
  if wait_for "$expect" 45; then
    echo "PASS $name opens ($expect)"
  else
    echo "FAIL $name did not show: $expect"; status=1
  fi
  adb exec-out screencap -p > "$OUT/$name.png"
done

# 3. Inside the WebView (DevTools, test builds): ZK Store is reachable, and
# "Continue with ZK Store" hands the sign-in to the browser without an error
eval_js() { bun mobile/scripts/webview-eval.ts "$1" 2>&1; }
adb shell am force-stop "$PKG"
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
wait_for 'text="Calendar"' 30 && tap "Calendar"
wait_for "Connect your vault to use Calendar" 45
sock=$(adb shell cat /proc/net/unix | grep -oE 'webview_devtools_remote_[0-9]+' | head -1)
if [ -z "$sock" ]; then
  echo "FAIL no WebView DevTools socket (build without DESK_WEBVIEW_DEBUG=1?)"; status=1
else
  adb forward tcp:9222 "localabstract:$sock"
  echo "WebView: $(eval_js 'navigator.userAgent') online=$(eval_js 'navigator.onLine')"
  health=$(eval_js 'fetch("https://zk.nexys.io/health").then(r => "HTTP " + r.status).catch(e => "ERROR " + e)')
  echo "fetch zk.nexys.io/health from the WebView: $health"
  case "$health" in "HTTP 200") echo "PASS ZK Store reachable from the WebView" ;; *) echo "FAIL ZK Store not reachable from the WebView"; status=1 ;; esac
  eval_js '[...document.querySelectorAll("button")].find(b => /Connect to ZK Store/.test(b.textContent))?.click(), "ok"' >/dev/null
  sleep 2
  eval_js '[...document.querySelectorAll("button")].find(b => /Continue with ZK Store/.test(b.textContent))?.click(), "ok"' >/dev/null
  sleep 6
  dialog=$(eval_js 'document.querySelector(".zk-error")?.textContent ?? (document.body.innerText.match(/Waiting for your browser/) ? "waiting" : "neither")')
  echo "After Continue with ZK Store: $dialog"
  adb exec-out screencap -p > "$OUT/continue-with-zk.png"
  case "$dialog" in waiting) echo "PASS sign-in waiting for the browser" ;; *) echo "FAIL sign-in: $dialog"; status=1 ;; esac
  if adb logcat -d | grep -E "START .*act=android.intent.action.VIEW.*zk.nexys.io" >/dev/null; then
    echo "PASS the app opened ZK Store in the phone's browser"
  else
    echo "FAIL the app didn't open ZK Store in the browser"; adb logcat -d | grep -E "START u0" | tail -5; status=1
  fi
fi

# 4. One web view for every app: what Calendar keeps in its page session
# (where the vault key lives) is still there in Contacts, so connecting the
# vault in one app connects them all
if [ -n "$sock" ]; then
  adb shell input keyevent KEYCODE_BACK
  sleep 1
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  wait_for 'text="Calendar"' 30 && tap "Calendar"
  wait_for "Connect your vault to use Calendar" 45
  sock=$(adb shell cat /proc/net/unix | grep -oE 'webview_devtools_remote_[0-9]+' | head -1)
  adb forward tcp:9222 "localabstract:$sock"
  eval_js 'sessionStorage.setItem("desk-smoke", "shared"), "ok"' >/dev/null
  adb shell input keyevent KEYCODE_BACK
  wait_for 'text="Contacts"' 15
  for _ in 1 2 3 4; do
    dump | grep -q 'text="Contacts"' && break
    adb shell input swipe "$((W / 2))" "$((H * 3 / 4))" "$((W / 2))" "$((H / 4))" 300
    sleep 1
  done
  tap "Contacts"
  wait_for "Connect your vault to use Contacts" 45
  shared=$(eval_js 'location.pathname + " " + sessionStorage.getItem("desk-smoke")')
  echo "Contacts after Calendar: $shared"
  adb exec-out screencap -p > "$OUT/contacts-after-calendar.png"
  case "$shared" in "/contacts shared") echo "PASS apps share one page session" ;; *) echo "FAIL apps don't share a page session: $shared"; status=1 ;; esac
fi

[ $status = 0 ] || diagnose
exit $status
