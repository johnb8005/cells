// Lets a page in the WebView open the phone's camera app: Drawers' "Scan
// document" (an <input type="file" capture>) and any other photo field.
//
// react-native-webview answers such an input with an IMAGE_CAPTURE intent,
// but first asks Android whether some app handles it (resolveActivity). Since
// Android 11 an app only sees the apps its manifest says it looks for, so
// without the <queries> entry below that answer is "none" and the tap does
// nothing at all: no camera, no error, the page waits forever.
//
// CAMERA must stay out of the manifest: if it is declared, react-native-webview
// wants it granted before it offers the camera, and it never asks for it on a
// file input. The camera app takes the photo, so Desk needs no permission.
const IMAGE_CAPTURE = "android.media.action.IMAGE_CAPTURE";

function addImageCaptureQuery(manifest) {
  manifest.queries ??= [];
  const has = manifest.queries.some((q) =>
    (q.intent ?? []).some((i) =>
      (i.action ?? []).some((a) => a.$?.["android:name"] === IMAGE_CAPTURE),
    ),
  );
  if (!has) {
    if (!manifest.queries.length) manifest.queries.push({});
    const queries = manifest.queries[0];
    queries.intent ??= [];
    queries.intent.push({ action: [{ $: { "android:name": IMAGE_CAPTURE } }] });
  }
  return manifest;
}

function withCameraCapture(config) {
  // Required here, not at the top: the repo's own `bun test` loads this file
  // for its unit test without mobile/'s dependencies installed
  const { withAndroidManifest } = require("expo/config-plugins");
  return withAndroidManifest(config, (config) => {
    addImageCaptureQuery(config.modResults.manifest);
    return config;
  });
}

module.exports = withCameraCapture;
module.exports.addImageCaptureQuery = addImageCaptureQuery;
