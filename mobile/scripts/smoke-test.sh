#!/usr/bin/env bash
# Installs the APK on a running emulator, checks that the app's bundled server
# serves every Desk app, then opens each app from the Desk shell's new tab
# page and checks that it renders in its tab. Screenshots land in smoke/. Used by android.yml.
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

# 1. The bundled server answers on the phone (a cold first start on the
# emulator can take longer than the 15 s above, and right after install the
# first launch can be dropped without a word: launch again while the app's
# process isn't up, or the server never starts)
adb forward tcp:8735 tcp:8735
for i in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8735/)" = 200 ] && break
  if [ $((i % 10)) = 0 ] && [ -z "$(adb shell pidof "$PKG")" ]; then
    echo "  (the app isn't running before its server answered, launching again)"
    adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  fi
  sleep 1
done
for route in "" apps notes calendar messages contacts mail cells wasm_bg.wasm; do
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

# Downloads: a page hands the bytes over, Android's downloader fetches them
# back by address (packages/platform/saveFile.ts)
printf '%%PDF-1.4 smoke' > "$OUT/sample.pdf"
dl_id=$(curl -s -X POST -H "X-Desk-Download: 1" -H "Content-Type: application/pdf" \
  --data-binary @"$OUT/sample.pdf" http://127.0.0.1:8735/download)
dl_headers=$(curl -s -D - -o "$OUT/fetched.pdf" "http://127.0.0.1:8735/download/$dl_id/Q4%20report.pdf")
if [[ "$dl_id" =~ ^[0-9a-f]{32}$ ]] && cmp -s "$OUT/sample.pdf" "$OUT/fetched.pdf" &&
  grep -qi "content-disposition: attachment" <<< "$dl_headers" &&
  grep -qi "content-type: application/pdf" <<< "$dl_headers" &&
  [ "$(curl -s -o /dev/null -w "%{http_code}" -X POST --data x http://127.0.0.1:8735/download)" = 405 ] &&
  [ "$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8735/download/0123456789abcdef0123456789abcdef/x.pdf)" = 404 ]; then
  echo "PASS downloads on the app's server"
else
  echo "FAIL downloads on the app's server (id '$dl_id')"; echo "$dl_headers"; status=1
fi
rm -f "$OUT/sample.pdf" "$OUT/fetched.pdf"

# 2. Each app opens from the Desk shell's new tab page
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

# The new tab page's search box: the shell is up and shows its launcher
LAUNCHER="Search apps, tabs and files"

# A fresh start (no tabs kept from the last run) on the new tab page
# (Right after pm clear the package can still be settling and a launch is
# dropped without a word, so launch again until the app's process is up)
fresh_start() {
  adb shell am force-stop "$PKG"
  adb shell pm clear "$PKG" >/dev/null
  sleep 2
  for _ in 1 2 3 4 5; do
    adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
    sleep 3
    adb shell pidof "$PKG" >/dev/null 2>&1 && break
    echo "  (the app didn't start after clearing its data, launching again)"
  done
  # The process can also go away again while the shell loads (seen on CI:
  # no crash, the home screen on top): launch again whenever it's gone
  for _ in $(seq 1 45); do
    if dump | grep -q "$LAUNCHER"; then return 0; fi
    if ! adb shell pidof "$PKG" >/dev/null 2>&1; then
      echo "  (the app went away before its shell appeared, launching again)"
      adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
    fi
    sleep 1
  done
  return 1
}

# app name on the new tab page | text the app shows once open
CHECKS=(
  "Notes|No notes yet"
  "Calendar|Connect your vault to use Calendar"
  "Messages|Connect your vault to use Messages"
  "Contacts|Connect your vault to use Contacts"
  "Mail|Connect your vault to use Mail"
  "Cells|Sheet1"
)

for check in "${CHECKS[@]}"; do
  name="${check%%|*}"; expect="${check#*|}"
  if ! fresh_start; then
    echo "FAIL the Desk shell did not appear"; adb exec-out screencap -p > "$OUT/home.png"
    diagnose; exit 1
  fi
  if ! tap "$name"; then
    echo "FAIL $name not found on the new tab page"; status=1; continue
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
# The same, in the app on screen (its tab's frame)
eval_tab() { bun mobile/scripts/webview-eval.ts --tab "$1" 2>&1; }
fresh_start && tap "Calendar"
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
  echo "Calendar tab knows it's in the app: $(eval_tab 'String(!!window.__DESK_ANDROID__)')"
  # The app's Connect vault opens the one vault dialog, which the shell shows
  # over the whole window
  eval_tab '[...document.querySelectorAll("button")].find(b => /^Connect vault$/.test(b.textContent.trim()))?.click(), "ok"' >/dev/null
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

# 4. Tabs: a second app opens in its own tab next to the first, both share
# one page session (so connecting the vault in one connects them all), and
# the tabs are still there after the app is closed and opened again
if [ -n "$sock" ]; then
  fresh_start && tap "Calendar"
  wait_for "Connect your vault to use Calendar" 45
  sock=$(adb shell cat /proc/net/unix | grep -oE 'webview_devtools_remote_[0-9]+' | head -1)
  adb forward tcp:9222 "localabstract:$sock"
  eval_tab 'sessionStorage.setItem("desk-smoke", "shared"), "ok"' >/dev/null
  tap "Home"
  wait_for "$LAUNCHER" 15
  tap "Contacts"
  wait_for "Connect your vault to use Contacts" 45
  shared=$(eval_tab 'location.pathname + " " + sessionStorage.getItem("desk-smoke")')
  echo "Contacts after Calendar: $shared"
  adb exec-out screencap -p > "$OUT/contacts-after-calendar.png"
  case "$shared" in "/contacts shared") echo "PASS apps share one page session" ;; *) echo "FAIL apps don't share a page session: $shared"; status=1 ;; esac
  tabs=$(eval_js 'document.querySelector(".shell-bar-count")?.textContent')
  case "$tabs" in 2) echo "PASS two tabs open" ;; *) echo "FAIL expected 2 tabs, the bar says: $tabs"; status=1 ;; esac
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  if wait_for "Connect your vault to use Contacts" 45; then
    sock=$(adb shell cat /proc/net/unix | grep -oE 'webview_devtools_remote_[0-9]+' | head -1)
    adb forward tcp:9222 "localabstract:$sock"
    kept=$(eval_js 'JSON.parse(localStorage.getItem("desk-shell-tabs")).tabs.map(t => t.url).join(" ")')
    echo "Tabs after restarting: $kept"
    case "$kept" in "/calendar /contacts") echo "PASS tabs come back after a restart" ;; *) echo "FAIL tabs after a restart: $kept"; status=1 ;; esac
  else
    echo "FAIL the open tab didn't come back after a restart"; status=1
  fi
  adb exec-out screencap -p > "$OUT/after-restart.png"
fi

# 5. A photo field with capture (Drawers' Scan document) opens the camera app.
# Android 11+ hides the camera from the app unless its manifest asks to see it
# (plugins/withCameraCapture.js); then the tap did nothing at all.
if [ -n "$sock" ]; then
  fresh_start && tap "Calendar"
  wait_for "Connect your vault to use Calendar" 45
  sock=$(adb shell cat /proc/net/unix | grep -oE 'webview_devtools_remote_[0-9]+' | head -1)
  adb forward tcp:9222 "localabstract:$sock"
  adb logcat -c
  eval_tab 'var i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.capture = "environment"; i.hidden = true; document.body.appendChild(i); i.click(), "ok"' >/dev/null
  sleep 4
  adb exec-out screencap -p > "$OUT/camera.png"
  if adb logcat -d | grep -E "START .*act=android.media.action.IMAGE_CAPTURE" >/dev/null; then
    echo "PASS a photo field with capture opens the camera app"
  else
    echo "FAIL a photo field with capture didn't open the camera app"
    adb logcat -d | grep -E "RNCWebViewModule|START u0" | tail -5; status=1
  fi
  adb shell input keyevent KEYCODE_BACK
fi

[ $status = 0 ] || diagnose
exit $status
