# Desk

[![CI](https://github.com/johnb8005/desk/actions/workflows/ci.yml/badge.svg)](https://github.com/johnb8005/desk/actions/workflows/ci.yml)

**Your whole desk, private by default.** Desk is a suite of ten apps (spreadsheets,
documents, a whiteboard, notes, files, PDFs, a calendar, chat, mail and contacts)
that live on your device or in your own end-to-end encrypted vault. No sign-up, no
subscription, no tracking.

Use it at **[desk.nexys.io](https://desk.nexys.io)**, or install it on Linux, macOS,
Windows or Android from the [latest release](https://github.com/johnb8005/desk/releases/latest).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/landing-dark.png">
  <img alt="The Desk landing page: a Cells spreadsheet and the Desk apps on a phone" src="docs/screenshots/readme/landing-light.png">
</picture>

## The apps

|              | App                               | What it's for                                                                                   |
| ------------ | --------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Create**   | [Cells](docs/APPS.md#cells)       | Spreadsheets: 400+ formulas, charts and conditional formatting, with Excel and CSV in and out   |
|              | [Letters](docs/APPS.md#letters)   | Documents with styles, tables, pictures, comments and track changes; opens and saves Word files |
|              | [Boards](docs/APPS.md#boards)     | An infinite whiteboard for diagrams, flowcharts and sketches                                    |
|              | [Notes](docs/APPS.md#notes)       | Quick Markdown notes that work offline, synced through the vault if you like                    |
| **Organize** | [Drawers](docs/APPS.md#drawers)   | Files and folders with previews, search and a forgiving trash; scans paper into PDFs            |
|              | [Reader](docs/APPS.md#reader)     | PDFs with thumbnails, contents, search, links and print                                         |
|              | [Calendar](docs/APPS.md#calendar) | Month, week and day views, repeating events, `.ics` in and out                                  |
| **Connect**  | [Messages](docs/APPS.md#messages) | End-to-end encrypted one-to-one and group chat between Desk users                               |
|              | [Mail](docs/APPS.md#mail)         | Email on your own address, sealed in your vault, with on-device search and spam filtering       |
|              | [Contacts](docs/APPS.md#contacts) | Your address book and each person's public keys, vCard in and out                               |

All ten open as tabs in one window, with a shared search (Ctrl+K) and one place to
connect your vault.

## Private by design

- **On your device first.** Cells, Letters, Boards, Notes, Drawers and Reader work
  without an account and without a connection. Everything runs in the browser; the
  spreadsheet engine is [IronCalc](https://www.ironcalc.com/) compiled to WebAssembly.
- **Your own vault for sync.** Connect a [ZK Store](https://zk.nexys.io)
  vault (with a passkey or a recovery phrase) and your files, notes, calendar, contacts,
  chats and mail sync across your devices. Everything is encrypted on the device before
  it leaves, so the server only ever holds ciphertext. Calendar, Contacts, Messages and
  Mail keep everything in the vault, so they ask you to connect it first.
- **Yours to keep.** Excel, Word, CSV, Markdown, PDF, `.ics`, vCard and `.eml` in and
  out, so nothing is locked in.

## Get Desk

| Where   | How                                                                                                                          |
| ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Browser | [desk.nexys.io](https://desk.nexys.io). Install it as an app from the browser (PWA); it works offline after the first visit. |
| Linux   | `Desk_<version>_amd64.deb` from the [releases](https://github.com/johnb8005/desk/releases/latest)                            |
| macOS   | `Desk_<version>_universal.dmg` (Apple silicon and Intel). Not notarized yet: open it the first time with right-click, Open.  |
| Windows | `Desk_<version>_x64-setup.exe`. Not signed yet: on the SmartScreen warning, click More info, then Run anyway.                |
| Android | The APK from the [releases](https://github.com/johnb8005/desk/releases/latest)                                               |

The desktop app opens and saves real files (double-click an `.xlsx`, `.docx`, `.pdf`,
`.ics` or `.vcf` and it opens in the right app) and offers each new release when it's out.
iOS isn't available yet.

## Development

You need [Bun](https://bun.sh) 1.4.5 or newer.

```bash
bun install
bun run dev          # http://localhost:3001, with hot reload
bun test             # tests
bun run typecheck    # type check
bun run format       # format (CI runs format:check)
bun run build        # production build in dist/
bun run preview      # serve the build at http://localhost:4173/desk/
```

The desktop app is built with Tauri (`bun run tauri dev`, `bun run tauri build`); see
[docs/DESKTOP.md](docs/DESKTOP.md). The Android app is an Expo project in `mobile/`;
see [mobile/README.md](mobile/README.md).

## Repository layout

A Bun workspace with one package per app and a few shared packages:

```
apps/desk         Landing page, router, tabbed shell and dev server (the one build entry)
apps/<app>        One package per app: cells, letter, boards, notes, drawers, reader,
                  calendar, messages, mail, contacts
packages/platform Config, PWA and service worker, theme, desktop and Android bridges
packages/shell    The chrome every app shows: product switcher, sign-in, shared styles
packages/zk       ZK Store: vault session, files, shares and live channels
packages/people   The shared address book and key directory
packages/ui       UI primitives (button, input, select…)
mobile/           Android app (Expo), outside the workspace
src-tauri/        Desktop app (Tauri)
deploy/           The Cloudflare Worker that serves desk.nexys.io
```

Apps never import each other: only `apps/desk` loads them, each in its own chunk, and
`test/boundaries.test.ts` enforces it.

## Documentation

- [docs/APPS.md](docs/APPS.md): what each app does and where its code lives
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the workspace, the tabbed shell, the vault and the PWA
- [docs/DESKTOP.md](docs/DESKTOP.md): building and using the desktop app
- [docs/MAIL_ZK_STORE.md](docs/MAIL_ZK_STORE.md): how Mail works on ZK Store
- [mobile/README.md](mobile/README.md): the Android app and its notifications
