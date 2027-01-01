# The Desk apps

What each app does and where its code lives. The apps are listed in the same
groups as the landing page: **Create**, **Organize** and **Connect**. For how
they fit together (the shell, the vault, the build), see
[ARCHITECTURE.md](ARCHITECTURE.md).

- Create: [Cells](#cells) · [Letters](#letters) · [Boards](#boards) · [Notes](#notes)
- Organize: [Drawers](#drawers) · [Reader](#reader) · [Calendar](#calendar)
- Connect: [Messages](#messages) · [Mail](#mail) · [Contacts](#contacts)

# Create

## Cells

`/cells` is the spreadsheet (`apps/cells`). The grid is drawn on a canvas, and
formulas run in [IronCalc](https://www.ironcalc.com/), compiled to WebAssembly,
with more than 400 functions.

- Multi-sheet workbooks, cell formatting, borders, merges, wrapping, number and
  accounting formats, sort, filter and freeze panes
- Charts, conditional formatting, data validation, named ranges, notes and comments
- Excel (`.xlsx`, `.xls`) and CSV in and out, keeping print setup, conditional
  formatting and tables from Excel files
- Workbooks are saved in the browser (sql.js, SQLite compiled to WebAssembly,
  `engine/storage.ts`), or in the vault, where a shared workbook is edited live by
  everyone who has it open (`live/cellsLive.ts`)

## Letters

`/docs` is Letters, the word processor for everyday letters, notes and reports, saved in the browser or your vault:

- A4 page view with a Google Docs style menu bar and formatting bar: paragraph styles
  (Title, Headings), fonts and point sizes, bold/italic/underline/strike, colours and
  highlight, alignment, line spacing, bullets, numbers and checklists, links
- Pictures (upload, paste, drag and drop; click to resize), tables (size grid, Tab
  between cells, right-click to add or remove rows and columns), page breaks
- Find and replace (Ctrl+F / Ctrl+H), undo/redo for every change
- Headers, footers and page numbers (Insert > Header & footer), printed on every page
  and kept in Word files, with an option to leave the first page blank
- Track changes, comments, footnotes and a table of contents
- Open Word (.docx) and Markdown; download as Word, PDF (print), Markdown or HTML

The editor (`apps/letter/DocumentEditor.tsx`) is a contentEditable page whose HTML is the
document; `apps/letter/editor/` holds the pieces: cleaning pasted HTML and Markdown
conversion (`html.ts`), Word export/import (`docx.ts`), undo history, paragraph styles,
lists, tables, pictures and find.

## Boards

`/boards` is a whiteboard (`apps/boards`): an infinite canvas for diagrams,
flowcharts and sketches, with shapes, connectors, a minimap, a properties panel,
undo history (`utils/commandHistory.ts`) and export (`utils/export.ts`).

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

# Organize

## Drawers

`/drawers` is the file manager (`apps/drawers`): folders, search, quick previews
(text, images, CSV, PDF), multi-select, move, and a trash with undo.

- Files live in the browser (IndexedDB) or in the ZK Store vault. With the vault
  unlocked, Drawers keeps the two in step: again when the vault connects, the
  network comes back or the tab is shown, and every minute while it's open
  (`drawersVaultSync.ts`, `drawersBackend.ts`).
- "Open with" hands a file to the app that edits it, in a new tab.
- The scanner (`scan/`) turns phone photos of paper into a PDF, one page per
  photo, without a PDF library (`scan/scanPdf.ts`).

## Reader

`/reader` is a PDF reader (`apps/reader`, on pdf.js): pages, thumbnails, the
document's contents, search, links and print. It opens PDFs from the device,
from Drawers, from the vault, from a double-click in the desktop app, and from
other Android apps ("Open with", Share). Reader never changes the file;
`openSource.ts` lists the addresses other apps use to open one.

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

# Connect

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
- To start a chat, share your profile as a QR code, an NFC tag or an invite link
  (`Profile.tsx`, `QrScanner.tsx`); the other person scans or opens it.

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
  [MAIL_ZK_STORE.md](MAIL_ZK_STORE.md), which also lists what ZK Store doesn't
  do yet. Mail also shows any `.eml` in the vault (what Postbox's Worker writes, or files
  from Drawers) and imports dropped `.eml` files.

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
- Other apps look keys up with `@desk/people/directory` (the shared address book in `packages/people`): `keysFor(email)`,
  `contactForKey(key)`, `fingerprint(key)`.
