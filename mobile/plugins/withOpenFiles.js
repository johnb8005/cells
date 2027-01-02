// Lists Desk among the apps that open PDFs, spreadsheets, Word documents and
// Markdown: in Android's "Open with" choice (a file tapped in Files, a
// download, an attachment) and in the Share menu. The file then opens in
// Reader, Cells, Letter or Notes (App.tsx, apps.ts, modules/desk-server).
//
// A <data> with only a mimeType matches content:// and file:// addresses,
// which is how other apps hand files over.
const MIME_TYPES = [
  "application/pdf",
  // Cells
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "text/comma-separated-values",
  // Letter
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  // Notes
  "text/markdown",
  "text/x-markdown",
];

// Only in "Open with": many file managers call a .md file text/plain, but in
// the Share menu text/plain is for sharing a piece of text, not a file
const VIEW_ONLY_MIME_TYPES = ["text/plain"];

const VIEW = "android.intent.action.VIEW";
const SEND = "android.intent.action.SEND";
const DEFAULT = "android.intent.category.DEFAULT";

const filterFor = (action, mimeType) => ({
  action: [{ $: { "android:name": action } }],
  category: [{ $: { "android:name": DEFAULT } }],
  data: [{ $: { "android:mimeType": mimeType } }],
});

const sameFilter = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Adds the "open" and "share" filters to the app's main activity. */
function addOpenFileFilters(manifest) {
  const app = manifest.application?.[0];
  const activities = app?.activity ?? [];
  const main =
    activities.find((a) => a.$?.["android:name"] === ".MainActivity") ??
    activities[0];
  if (!main) throw new Error("withOpenFiles: no activity in the manifest");
  main["intent-filter"] ??= [];
  const add = (action, mimeType) => {
    const filter = filterFor(action, mimeType);
    if (!main["intent-filter"].some((f) => sameFilter(f, filter)))
      main["intent-filter"].push(filter);
  };
  for (const mimeType of MIME_TYPES)
    for (const action of [VIEW, SEND]) add(action, mimeType);
  for (const mimeType of VIEW_ONLY_MIME_TYPES) add(VIEW, mimeType);
  return manifest;
}

function withOpenFiles(config) {
  // Required here, not at the top: the repo's own `bun test` loads this file
  // for its unit test without mobile/'s dependencies installed
  const { withAndroidManifest } = require("expo/config-plugins");
  return withAndroidManifest(config, (config) => {
    addOpenFileFilters(config.modResults.manifest);
    return config;
  });
}

module.exports = withOpenFiles;
module.exports.addOpenFileFilters = addOpenFileFilters;
module.exports.MIME_TYPES = MIME_TYPES;
module.exports.VIEW_ONLY_MIME_TYPES = VIEW_ONLY_MIME_TYPES;
