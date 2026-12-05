# Backlog

Ideas and known gaps for Desk, so they don't get lost. Tick items off (or delete them) as they ship.

## New apps

- [x] **Messaging**: chat between Desk users, built on zk.nexys.io / ZK Store sharing.
- [x] **Contacts**: address book with vCard (.vcf) import/export and a public key per contact (vCard `KEY`), kept in the vault. Other apps look keys up through `@desk/contacts/directory`.
- [ ] **Contacts: use the keys**: Messages, Mail and sharing look people up by key; a "my key" card to share your own once Desk has per-user public keys.
- [ ] **Video calls**: likely WebRTC.
- [x] **Mail (client)**: Postbox (johnb8005/postbox) ported into Desk as `apps/mail`.
      Parsing, threads, search and spam filtering run in the browser; mail and its index are
      vault files.
- [x] **Mail (zk-store)**: addresses on nexys.io, sealed inbound mail, sending; Desk Mail
      uses them ([docs/MAIL_ZK_STORE.md](docs/MAIL_ZK_STORE.md)).
- [ ] **Mail (zk-store) next**: send a built message (PGP/MIME, Autocrypt, attachments), a
      new-mail notice on the live channel, paging, custom domains
      ([docs/MAIL_ZK_STORE.md](docs/MAIL_ZK_STORE.md), section 5).
- [ ] **Mail follow-ups (client)**: listen for the new-mail notice on the vault live channel,
      drafts, attachments when composing, HTML compose, "start over with a new mail key",
      domain setup UI.

## Drawers: next round

Follow-ups from PR #85.

- [ ] Upload progress and cancel
- [ ] Share links using ZK Store sharing
- [ ] Starred and Recent views
- [ ] New spreadsheet / New document in the New menu
- [ ] Copy/cut/paste shortcuts, and Alt-drag to copy
- [ ] Trash support on zk.nexys.io
- [ ] Details panel with size, dates and sharing

## Vault saving

- [ ] Notes: save to the vault
- [ ] Calendar: save to the vault

## Live multi-user editing: hardening

- [ ] Conflicts when two people edit the same words
- [ ] Undo history resets on a remote change
- [ ] Cells: inserting a row while a remote edit is in progress
- [ ] Reconnect after a dropped connection
- [ ] More than two editors at once

## Office compatibility

The daily job now focuses on xlsx/docx compatibility, so Cells and Letter work as drop-in replacements for Excel and Word.

- [ ] Cells: xlsx import/export fidelity
- [ ] Letter: docx import/export fidelity
