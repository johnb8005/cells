#!/usr/bin/env bash
# Builds ios/ (made by `expo prebuild`, run by `bun run build:ios`) with Xcode.
# Nothing is signed: there is no Apple developer account behind this yet.
#
#   bash scripts/build-ios.sh             Simulator app: ios/build/Desk.app
#   bash scripts/build-ios.sh device      unsigned device app: ios/build/Desk.ipa,
#                                         for re-signing (Sideloadly, AltStore,
#                                         or Xcode with your own team)
#
# Needs macOS with Xcode and CocoaPods.
set -euo pipefail

TARGET="${1:-simulator}"
cd "$(dirname "$0")/../ios"
WORKSPACE=$(ls -d ./*.xcworkspace | head -1)
SCHEME=$(basename "$WORKSPACE" .xcworkspace)

case "$TARGET" in
  simulator)
    SDK=iphonesimulator
    DESTINATION="generic/platform=iOS Simulator"
    # Apple silicon Macs (and their simulators) only: half the compile time
    EXTRA=(ARCHS=arm64)
    ;;
  device)
    SDK=iphoneos
    DESTINATION="generic/platform=iOS"
    EXTRA=()
    ;;
  *)
    echo "Unknown target $TARGET (simulator or device)" >&2
    exit 1
    ;;
esac

set -x
xcodebuild \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration Release \
  -sdk "$SDK" \
  -destination "$DESTINATION" \
  -derivedDataPath build/derived \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  "${EXTRA[@]}" \
  build
set +x

PRODUCT="build/derived/Build/Products/Release-$SDK/$SCHEME.app"
test -d "$PRODUCT/desk-web" && test -f "$PRODUCT/$SCHEME" || {
  echo "The app has no bundled web build or executable ($PRODUCT)" >&2
  exit 1
}
rm -rf "build/$SCHEME.app" "build/$SCHEME.ipa" build/Payload
if [ "$TARGET" = simulator ]; then
  cp -R "$PRODUCT" "build/$SCHEME.app"
  echo "Built ios/build/$SCHEME.app"
else
  mkdir -p build/Payload
  cp -R "$PRODUCT" build/Payload/
  (cd build && zip -qry "$SCHEME.ipa" Payload)
  rm -rf build/Payload
  echo "Built ios/build/$SCHEME.ipa (unsigned)"
fi
