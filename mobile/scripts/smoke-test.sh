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
  echo "Timed out waiting for: $1"; return 1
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
  wait_for "text=\"$name\"" 60
  # Scroll so the lower cards are on screen too
  if ! dump | grep -q "text=\"$name\""; then adb shell input swipe 500 1500 500 500; sleep 1; fi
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
