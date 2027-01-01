# Desktop app

Desk also ships as a desktop app built with [Tauri 2](https://v2.tauri.app/)
(`src-tauri/`): a native window around the same bundle, with the WebAssembly files
included so it works offline from the first launch.

## Building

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

## Working with files

In the desktop app, Cells and Letters work on real files, like any desktop app:

- **New, Open, Save, Save As** use the system dialogs (Ctrl+N, Ctrl+O, Ctrl+S,
  Ctrl+Shift+S; Ctrl+W closes the window). Cells saves `.xlsx` (or the sheet on
  screen as `.csv`); Letters saves `.docx`, `.md` or `.html`.
- The window title shows the file name, with a `*` while there are unsaved
  changes, and closing a window with unsaved changes asks to save them.
- Each new or opened file gets its own tab; the new tab page lists recent files.
- The installers register Desk for `.xlsx`, `.xls`, `.csv`, `.tsv`, `.docx`, `.md`,
  `.txt`, `.ics`, `.vcf` and `.pdf`, so double-clicking one in the file manager (or
  "Open with Desk") opens it: spreadsheets in Cells, documents in Letters,
  Markdown as a note in Notes, PDFs in Reader, and calendars and contacts are imported into
  Calendar and Contacts. With Desk already open, the file opens as a new tab in the running window. On the
  Mac the types are declared in the app (`CFBundleDocumentTypes`), and Finder
  hands files over as an open event rather than on the command line.

In the browser, the apps keep their own behaviour (workbooks and letters saved in the browser,
import and download). The desktop code is in `packages/platform/desktopFiles.ts`,
`useDesktopFile.ts` and each app's `desktopFile.ts`. On macOS the shortcuts use Cmd
instead of Ctrl.

## Releases and updates

CI builds the three installers on every run (artifacts `desk-linux`, `desk-macos` and `desk-windows`) and attaches them to the GitHub Release of each version tag. The download page links to them, and on launch the app offers the installer for its own system when a newer release is out.
