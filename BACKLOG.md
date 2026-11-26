# Backlog

Ideas and known gaps for Desk, so they don't get lost. Tick items off (or delete them) as they ship.

## New apps

- [ ] **Messaging**: chat between Desk users, built on zk.nexys.io / ZK Store sharing.
- [ ] **Video calls**: likely WebRTC.
- [ ] **Mail**: port Postbox (johnb8005/postbox) into Desk as `apps/mail`.
  - zk-store handles receiving through a sealed, write-only inbox endpoint, plus a sending relay.
  - The client does parsing, search and spam filtering locally.
  - Estimate: 1.5 to 2 weeks on each side (client and zk-store).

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
