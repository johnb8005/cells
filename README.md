# EuroSheets

[![CI](https://github.com/johnb8005/cells/actions/workflows/ci.yml/badge.svg)](https://github.com/johnb8005/cells/actions/workflows/ci.yml)

A web-based spreadsheet application built with Bun, React 19, and Canvas rendering.

## Features

- Canvas-based grid rendering for performance
- Formula support via IronCalc WASM engine
- Client-side persistence with sql.js (SQLite in the browser)
- Multi-sheet workbooks
- Cell formatting (bold, italic, colors, borders)
- Column/row resizing
- XLSX import/export

## Getting Started

```bash
# Install dependencies
bun install

# Run development server
bun run dev

# Run tests
bun test

# Type check
bun run typecheck

# Build for production
bun run build
```

## Desktop app

The suite also ships as a desktop app built with [Tauri 2](https://v2.tauri.app/) (`src-tauri/`): a native window around the same bundle, with the WASM files included so it works offline from the first launch.

```bash
# Linux needs the WebKitGTK headers once:
# sudo apt-get install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev

bun run tauri dev     # window on the dev server (bun run dev)
bun run tauri build   # installer in src-tauri/target/release/bundle/
```

It builds for Linux, macOS and Windows, each on its own system (Tauri doesn't cross-compile):

| System  | Installer                                                        | Build command                                                       |
| ------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| Ubuntu  | `Desk_<version>_amd64.deb`                                       | `bun run tauri build --bundles deb`                                 |
| macOS   | `Desk_<version>_universal.dmg` (Apple silicon and Intel, 10.15+) | `bun run tauri build --target universal-apple-darwin --bundles dmg` |
| Windows | `Desk_<version>_x64-setup.exe` (and an `.msi`)                   | `bun run tauri build --bundles nsis,msi`                            |

The universal Mac build needs both Rust targets once: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`. Windows needs the Visual Studio C++ build tools; the installer fetches the WebView2 runtime if the PC doesn't have it (Windows 11 does).

The Mac and Windows builds aren't signed with a developer certificate yet, so the first launch shows the system's warning:

- **macOS:** "Desk can't be opened because Apple cannot check it". Open it once from Finder with right-click, Open (or System Settings, Privacy & Security, Open Anyway). The app is ad-hoc signed, so it runs on Apple silicon.
- **Windows:** SmartScreen's "Windows protected your PC". Click More info, then Run anyway. The setup .exe installs for the current user, without admin rights.

The app icon is generated from `src-tauri/app-icon.png` (the 1024 px rounded Desk icon) with `bun run tauri icon src-tauri/app-icon.png -o src-tauri/icons`.

In the desktop app, Cells and Letters work on real files, like any desktop app:

- **New, Open, Save, Save As** use the system dialogs (Ctrl+N, Ctrl+O, Ctrl+S,
  Ctrl+Shift+S; Ctrl+W closes the window). Cells saves `.xlsx` (or the sheet on
  screen as `.csv`); Letters saves `.docx`, `.md` or `.html`.
- The window title shows the file name, with a `*` while there are unsaved
  changes, and closing a window with unsaved changes asks to save them.
- Each new or opened file gets its own tab; the new tab page lists recent files.
- The installers register Desk for `.xlsx`, `.xls`, `.csv`, `.tsv`, `.docx`, `.md`,
  `.txt`, `.ics`, `.vcf` and `.pdf`, so double-clicking one in the file manager (or
  "Open with Desk") opens it: spreadsheets in Cells, documents in Letter,
  Markdown as a note in Notes, PDFs in Reader, and calendars and contacts are imported into
  Calendar and Contacts. With Desk already open, the file opens as a new tab in the running window. On the
  Mac the types are declared in the app (`CFBundleDocumentTypes`), and Finder
  hands files over as an open event rather than on the command line.

The browser keeps its own behaviour (workbooks and letters saved in the browser,
import and download). The desktop code is in `packages/platform/desktopFiles.ts`,
`useDesktopFile.ts` and each app's `desktopFile.ts`.

- On macOS the shortcuts use Cmd instead of Ctrl.

CI builds the three installers on every run (artifacts `desk-linux`, `desk-macos` and `desk-windows`) and attaches them to the GitHub Release of each version tag. The download page links to them, and on launch the app offers the installer for its own system when a newer release is out.

## Repository layout

A Bun workspace: one package per app, plus the shared packages they build on.

| Path                | Package          | What's in it                                                                                |
| ------------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| `apps/desk`         | `@desk/desk`     | Home page, router, dev server; the one build entry (`index.html`)                           |
| `apps/cells`        | `@desk/cells`    | Spreadsheet: grid, formula engine, charts, templates                                        |
| `apps/letter`       | `@desk/letter`   | Letters, the document editor (`/docs`)                                                      |
| `apps/drawers`      | `@desk/drawers`  | File manager, with a scanner that turns phone photos of paper into PDFs                     |
| `apps/boards`       | `@desk/boards`   | Whiteboard                                                                                  |
| `apps/notes`        | `@desk/notes`    | Notes: quick Markdown notes, optionally synced through the vault (`/notes`)                 |
| `apps/calendar`     | `@desk/calendar` | Calendar in the ZK vault: month, week and day views, `.ics` import/export                   |
| `apps/messages`     | `@desk/messages` | Messages: end-to-end encrypted chats between Desk users on ZK Store (`/messages`)           |
| `apps/contacts`     | `@desk/contacts` | Contacts: address book with public keys and vCard import/export, in the vault (`/contacts`) |
| `apps/mail`         | `@desk/mail`     | Mail: the Postbox email client, end-to-end encrypted in the vault (`/mail`)                 |
| `apps/reader`       | `@desk/reader`   | Reader: PDF reader with thumbnails, contents, search, links and print (`/reader`)           |
| `packages/platform` | `@desk/platform` | Config and base path, PWA and service worker, theme, auth, cloud, Drawers file store        |
| `packages/shell`    | `@desk/shell`    | App chrome every app shows: product switcher, sign-in, cloud sidebar, shared styles         |
| `packages/ui`       | `@desk/ui`       | UI primitives (button, input, select…) and `cn()`                                           |
| `mobile`            | `@desk/mobile`   | Android app (Expo), outside the workspace; its APK is built on release                      |

Import shared code by package and path, such as `@desk/platform/config` or
`@desk/ui/button`; each package declares what it imports in its own `package.json`.
Apps never import each other: only `apps/desk` loads them, each with a dynamic
`import()`, so the build splits every app into its own chunks and a page downloads
only the app on screen. `test/boundaries.test.ts` enforces this. Tests live next to
the code in each package's `__tests__/`; `test/` holds the shared test setup.

## Letters (documents)

`/docs` is a word processor for everyday letters, notes and reports, saved in the browser:

- A4 page view with a Google Docs style menu bar and formatting bar: paragraph styles
  (Title, Headings), fonts and point sizes, bold/italic/underline/strike, colours and
  highlight, alignment, line spacing, bullets, numbers and checklists, links
- Pictures (upload, paste, drag and drop; click to resize), tables (size grid, Tab
  between cells, right-click to add or remove rows and columns), page breaks
- Find and replace (Ctrl+F / Ctrl+H), undo/redo for every change
- Headers, footers and page numbers (Insert > Header & footer), printed on every page
  and kept in Word files, with an option to leave the first page blank
- Open Word (.docx) and Markdown; download as Word, PDF (print), Markdown or HTML

The editor (`apps/letter/DocumentEditor.tsx`) is a contentEditable page whose HTML is the
document; `apps/letter/editor/` holds the pieces: cleaning pasted HTML and Markdown
conversion (`html.ts`), Word export/import (`docx.ts`), undo history, paragraph styles,
lists, tables, pictures and find.

## Notes

`/notes` is a deliberately small notes app, like the stock Android one: the home
screen lists every note by title, first lines and when it was created, newest
first, and "+" starts a new one. A note has a title and a formatted body with a
small toolbar: heading, bold, italic, bullets and numbers (Ctrl+B, Ctrl+I, and
"- ", "1. " or "## " typed at the start of a line work too). The body is stored
as plain Markdown, so the download button exports the note as a `.md` file with
the title as its heading. Notes are saved in the browser (localStorage) as you
type and work offline, and a note left empty is dropped when you go back to the
list.

Connecting a ZK Store vault (the lock button) is optional. Once it's unlocked,
every note is also kept in the vault as its own end-to-end encrypted Markdown
file in a `Notes` folder, so every device on the same vault sees the same notes
and Drawers and Letter open them. Edits sync a moment after typing stops, and
when the app comes back into view; while locked or offline they wait on the
device. When the same note changed on two devices, the newer edit wins.

## Calendar

`/calendar` is a calendar with month, week and day views. Click a day or a time
slot (or "New event") to add an event with a title, start and end, all day,
location, notes and a simple repeat (daily, weekly, monthly, yearly).

Unlike Cells and Letter, Calendar needs a ZK Store vault: until one is unlocked
it shows the shared "Connect your vault" screen. The whole calendar is one end-to-end
encrypted file in the vault, `Calendar/Calendar.ics` (`apps/calendar/vault.ts`),
so every device signed in to the vault sees the same events, and Drawers can
download the file as a normal `.ics`. Changes reach the vault a moment after
they're made; offline they wait on the device (in localStorage, as Letter's
documents do) and go out when it's back. Locking the vault clears the calendar
from the screen and the device unless changes are still waiting to be saved.

It reads and writes standard iCalendar (`.ics`, RFC 5545) files, so events move
to and from Google Calendar, Outlook and Apple Calendar: import with the upload
button or by dropping a file on the window, export the whole calendar or one
event. `apps/calendar/ics.ts` handles folded lines, escaped text, all-day
dates, UTC and zoned times (IANA names, Outlook's Windows names and custom
`VTIMEZONE`s), `DURATION`, and repeating events: `RRULE` (with `BYDAY`,
`BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `COUNT`, `UNTIL`), `RDATE`, `EXDATE`, and
changed or cancelled occurrences (`RECURRENCE-ID`). Repeats are worked out on
the event zone's wall clock (`recurrence.ts`), so a 9:00 meeting stays at 9:00
across daylight saving changes. Importing the same file again updates events
by their `UID` instead of doubling them. Exports include a `VTIMEZONE` for
each zone used.

## Messages

`/messages` is chat between Desk users: one to one or small groups, text only. Unlike
the other apps it has no local mode: it asks you to connect your ZK Store vault first.

- A conversation is a `.chat` file (JSON) in the starter's vault, under `Messages/`,
  shared by link as "Can edit". Others open the invite link, sign in to their own vault
  and join, the same way as a shared spreadsheet or document.
- Messages are delivered live on the share's live channel, and the sender also saves the
  conversation. Saves only go on top of the newest version; on a refusal the app reads
  the other copy, merges (messages are a set keyed by id) and saves again.
- Read state is a marker per person (the newest message they've seen), sent live and
  saved with the file. It drives the unread badges and the "Seen by" line. Typing is a
  live signal and isn't kept.
- Everything goes through ZK Store's share key, so the server relays and stores only
  ciphertext. Code: `apps/messages/chat.ts` (the model and merging) and
  `messagesStore.ts` (vault and live wiring).

## Contacts

`/contacts` is the address book, and where Desk keeps each person's public keys. Like
Calendar, it needs the vault: the whole address book is one encrypted
`Contacts/Contacts.vcf` in it, so every signed-in device sees the same contacts.

- Import reads vCard 2.1 (Outlook), 3.0 (Google, Apple) and 4.0 files, including folded
  lines, quoted-printable values, embedded photos and Apple's custom labels. Properties
  Desk doesn't show are kept and written back out. Importing the same people again merges
  them (same `UID`, or same name and a shared email or phone) instead of doubling them.
- Export writes vCard 3.0, which Google, Apple and Outlook all import (`vcard.ts` can
  also write 4.0).
- Public keys are the vCard `KEY` property, so they survive any export: OpenPGP, SSH, age,
  JWK or X.509 keys, as text, a link or a `data:` URI. Each shows a SHA-256 fingerprint
  to compare with its owner.
- Other apps look keys up with `@desk/contacts/directory`: `keysFor(email)`,
  `contactForKey(key)`, `fingerprint(key)`.

## Mail

`/mail` is email, ported from Postbox. Like Calendar and Messages it needs your ZK Store
vault, and everything stays in it, encrypted: one `.eml` file per message and an index
(`Mail/Mailbox.json`) for the list, threads, search and the spam filter.

- Mail is parsed, cleaned and searched in the browser (`apps/mail/mime.ts`,
  `sanitize.ts`, `mailbox.ts`). HTML mail shows in a sandboxed frame that loads nothing
  from the network until you choose "Load images".
- The spam filter is Postbox's naive Bayes (`spam.ts`). It learns only from your Spam /
  Not spam marks and starts filing once it has five of each.
- Mail uses the addresses your vault claims on ZK Store (`you@nexys.io` on zk.nexys.io),
  from Mail settings or ZK Store's own web app. Mail to them is sealed as it arrives, to
  a key only your vault opens (`seal.ts`); Mail opens it on the device and keeps it in
  the vault. Sending goes through ZK Store. See
  [docs/MAIL_ZK_STORE.md](docs/MAIL_ZK_STORE.md), which also lists what ZK Store doesn't
  do yet. Mail also shows any `.eml` in the vault (what Postbox's Worker writes, or files
  from Drawers) and imports dropped `.eml` files.

## The Desk shell (tabs)

Desk is one window with a strip of tabs, like a browser
(`apps/desk/shell/`). Each tab is a document, a mailbox, a chat or the calendar;
"+" (Ctrl+T in the installed and desktop apps) opens the new tab page, which lists
the apps, recently closed tabs and, in the desktop app, recent files. One search
box (Ctrl+K) finds apps, open tabs and files, and the Vault button and the
settings menu (theme) are shared by every app. On phones the strip becomes a
bottom bar (Home, Search, New, Tabs, Me) and a tab overview.

- **Each tab is an app's own page in an iframe** (`/cells?id=…`, `/mail`), so the apps
  stay separate bundles that load only when a tab shows them, keep their state
  while you're in another tab, and two spreadsheets can be open side by side. The
  same router runs in the frame and shows just the app (`IN_SHELL` in
  `packages/platform/shellHost.ts`).
- **The address follows the active tab**, so deep links and share links still open
  straight into the file: desk.nexys.io/cells?id=… opens the shell with that tab
  (or switches to it). The root stays the landing page in a browser; `/apps` is the
  new tab page.
- **Tabs come back** after a reload or restart (localStorage, `desk-shell-tabs`),
  without share links or sign-in answers.
- Apps ask the shell through `shellHost.ts`: open a tab (Drawers' "Open with", the
  product switcher, the desktop app's New and Open), close their tab (Ctrl+W, after
  "Save changes?"), and sign in with ZK Store from the top of the window. The tabs
  borrow the desktop and Android apps' injected globals from the shell page.
- **One way to connect the vault.** Every app connects through
  `packages/zk/ui/VaultConnect.tsx`: `openVault()` shows the single vault dialog
  (Continue with ZK Store, passkey, recovery phrase, new vault, lock), which the
  shell draws over the whole window whichever tab asked. Apps that need the vault
  show `VaultConnectScreen`, Cells and Letter's sidebar shows `VaultConnectPanel`,
  and headers use `VaultButton`. Apps don't render the dialog or their own
  sign-in screens.
- The tab model (open, close, reopen, reorder, saving) is plain TypeScript in
  `apps/desk/shell/tabs.ts`, tested in `apps/desk/__tests__/tabs.test.ts`.

## Installable apps (PWA)

Desk installs as one app. Each app still has its own web manifest
(`packages/platform/pwa/apps.ts`) that starts on its route, so an earlier install of
Cells or Mail keeps working, but every manifest's scope is all of Desk: they all open
the shell, and moving between tabs never leaves the installed window. The shell shows
an "Install" button for Desk when the browser offers it; on iOS it explains Add to Home
Screen.

`bun run build` (`scripts/build.ts`) bundles the app, writes the manifests and icons to
`dist/pwa/` and generates `dist/sw.js`. One service worker at the deployment base precaches
the whole build and caches the WASM from jsDelivr, so the apps work offline. A new deploy
installs in the background and shows a "new version" toast; Reload switches to it.

```bash
bun run build && bun run preview   # http://localhost:4173/desk/
bun scripts/generate-pwa-icons.ts  # regenerate packages/platform/pwa/icons (needs Playwright)
```

## Tech Stack

- **Runtime**: Bun
- **Frontend**: React 19 with Canvas API
- **Formula Engine**: IronCalc (WASM)
- **Storage**: sql.js (SQLite compiled to WASM)
- **File Import/Export**: xlsx
