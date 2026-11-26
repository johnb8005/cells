#!/usr/bin/env bash
# Installs the APK on a running emulator, opens each app from the home screen
# and checks that the bundled web app renders. Used by android.yml.
#   mobile/scripts/smoke-test.sh path/to/app.apk
set -euo pipefail
APK="$1"
PKG=com.johnb8005.desk
OUT=smoke
mkdir -p "$OUT"

adb install -r "$APK"
adb logcat -c

dump() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb shell cat /sdcard/ui.xml; }

# Waits up to $2 seconds for text $1 on screen
wait_for() {
  for _ in $(seq 1 "$2"); do
    if dump | grep -q "$1"; then return 0; fi
    sleep 1
  done
  echo "Timed out waiting for: $1. The screen shows:"
  dump | tr '>' '\n' | grep -o '\(text\|content-desc\)="[^"]\+"' || true
  return 1
}

# Screen height, for swipes that work on any emulator size
HEIGHT=$(adb shell wm size | sed -E 's/.*x([0-9]+).*/\1/' | tail -1)

# Scrolls the home screen down until text $1 is on screen (the list of nine
# apps is taller than a phone screen, more so on the emulator's small default)
scroll_to() {
  for _ in $(seq 1 8); do
    if dump | grep -q "text=\"$1\""; then return 0; fi
    adb shell input swipe 200 $((HEIGHT * 3 / 4)) 200 $((HEIGHT / 4)) 300
    sleep 1
  done
  echo "Could not find $1 on the home screen. It shows:"
  dump | tr '>' '\n' | grep -o '\(text\|content-desc\)="[^"]\+"' || true
  return 1
}

# Taps the centre of the first element whose text is $1
tap() {
  local bounds
  bounds=$(dump | tr '>' '\n' | grep "text=\"$1\"" | head -1 | sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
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

status=0
for check in "${CHECKS[@]}"; do
  name="${check%%|*}"; expect="${check#*|}"
  adb shell am force-stop "$PKG"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
  # The first card shows once the app has started; then find this one
  if ! wait_for 'text="Cells"' 60; then
    # The app never showed its home screen: report why and stop, since every
    # other check would wait out the same timeout
    echo "FAIL Desk did not start. Running: $(adb shell pidof "$PKG" || echo no)"
    adb exec-out screencap -p > "$OUT/start.png"
    echo "--- crash log"; adb logcat -d -b crash | tail -80 || true
    echo "--- app log"
    adb logcat -d | grep -E "$PKG|FATAL|ReactNative|ReactNativeJS|DeskServer|libc  |DEBUG   " | grep -v uiautomator | tail -120 || true
    exit 1
  fi
  if ! scroll_to "$name"; then
    echo "FAIL $name is not on the home screen"; status=1
    adb exec-out screencap -p > "$OUT/$name.png"
    continue
  fi
  tap "$name"
  if wait_for "$expect" 45; then
    echo "PASS $name opens ($expect)"
  else
    echo "FAIL $name did not show: $expect"; status=1
  fi
  adb exec-out screencap -p > "$OUT/$name.png"
done

adb logcat -d | grep -iE "chromium|desk-server|AndroidRuntime" | tail -50 || true
exit $status
