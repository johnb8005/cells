# How Desk is built

How the apps fit together: the workspace, the tabbed shell, the vault, and the
installable web app. What each app does is in [APPS.md](APPS.md); the desktop
app is in [DESKTOP.md](DESKTOP.md) and the Android app in
[mobile/README.md](../mobile/README.md).

## Workspace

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

## Hosting

`desk.nexys.io` is the production build served from an R2 bucket by a small
Cloudflare Worker (`deploy/desk-worker/`), which falls back to `index.html` for
client-side routes and sends the Content-Security-Policy and other security
headers in `csp.js`. CI deploys it on every push to `main`, tags a release and
builds the desktop installers and the Android APK for it.
