# Commercial readiness: Desk and ZK Store

**Date:** 26 November 2026. **Scope:** this repo (Desk: Cells, Letter, Drawers, Boards,
Notes, Calendar, Messages, Contacts, Mail, the Android APK and the Tauri desktop app) and
[zk-store](https://github.com/johnb8005/zk-store) (the backend behind zk.nexys.io).
**Method:** a read of both repositories, their CI history and the live `/health`
endpoint. Nothing here comes from a pen test, a load test or a legal review.

## Verdict

**Not yet ready to charge money. Ready for a free, clearly labelled beta with early adopters.**

| Segment                                                            | Ready?                                            | Why                                                                                                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free public beta (privacy-minded individuals, tech early adopters) | **Yes, after the 4 "beta" items below**           | The crypto design is sound, tests are green, and the apps are broad and usable.                                                                                  |
| Paying individuals ($5/month Pro)                                  | **Not yet**, roughly 4 to 8 weeks of focused work | No real terms or privacy policy, no billing UI or cancellation, no backups, no monitoring, the web app has no CSP and the APK is signed with a public debug key. |
| Paying businesses / teams                                          | **No**, a quarter or more                         | Also needs an outside security audit, admin and team accounts, a DPA, SLA and support, data residency answers, macOS and Windows apps, and Mail sending.         |

The product is unusually far along for its feature surface: nine apps, real end-to-end
encryption, live co-editing, sharing, versioning, an SDK, an MCP server and an
S3-compatible API. What's missing is mostly the business shell around it (legal, billing,
operations), plus a few security hardening items that matter more because the
selling point is "we can't read your data".

## What's solid

- **Crypto design.** Per-file AES-256-GCM keys wrapped by a per-vault `userKey`; passkeys
  via WebAuthn PRF + HKDF; a 12-word BIP39 recovery phrase; invites with one-time keys
  over a 5-minute window; share links keep their key in the URL fragment and still require
  the recipient to sign in and join. Passkey assertions are verified in-house with EdDSA
  and ES256 only. Key rotation locks out old devices and tokens. The server never sees
  names or plaintext.
- **Metadata discipline.** No access logs, no IPs, no per-request timestamps; challenges,
  invites and live traffic are memory-only. This is a real differentiator worth stating in
  the privacy policy.
- **Server-side guard rails.** Vault isolation by proof hash, conditional writes
  (`If-Match`) for the file index, per-vault storage quotas (1 GB free, 100 GB Pro),
  hourly rate limits on vault and passkey creation, Stripe state written only by verified
  webhooks.
- **Engineering hygiene.** OpenAPI contract checked in CI, a typed client generated from
  it, tests next to the code (64 test files in Desk, API + CLI end-to-end in zk-store),
  `clippy -D warnings`, a distroless non-root image, automatic tagged releases.
- **CI is green where it counts.** In Desk's last 100 runs on `main`, 31 failed, but the
  failures are the **Deploy to Bramble** step, not tests, type checks or builds. zk-store's
  CI on `main` passed 56 of the last 64 completed runs.
- **Licences of dependencies are permissive.** ironcalc (MIT/Apache-2.0), exceljs, docx,
  marked, turndown, recharts, sql.js, html2canvas, radix, Tauri, Expo (MIT), mammoth
  (BSD-2), lucide (ISC), jszip (MIT/GPLv3 dual, MIT applies), postal-mime (MIT). Nothing
  copyleft is bundled, so selling a closed product is fine. A generated third-party
  notices file is still needed (see below).

## Blockers before charging money

Ordered by risk. Effort is a rough guess for one person working with Claude.

### P0: must fix before the first paid signup

1. **Get the website deploying again.** desk.nexys.io has served the 8 November build
   since Bramble disappeared. PR #100 moves the deploy to Cloudflare R2 and only needs the
   five secrets and variables it lists. _Effort: 15 minutes for you, then one CI run._
2. **Real Terms of Service and a Privacy Policy.** `apps/desk/router/Terms.tsx` is a
   generic template from February: it names only Cells and Letters, names no company,
   governing law or contact, says nothing about payment, refunds, cancellation, quotas,
   account termination, acceptable use or what happens to data when a subscription lapses.
   There is no privacy policy at all, which GDPR requires as soon as you process EU
   personal data (and Stripe will). Also needed: an imprint/legal notice if you sell from
   the EU, and a sub-processor list (Cloudflare, Stripe, GitHub for releases).
   _Effort: a few days with a lawyer or a reputable template service._
3. **Backups of the ZK Store bucket.** Everything (blobs, `credentials.csv`,
   `vaults.csv`, shares, subscriptions) lives in one R2 bucket, `zk-store`, with no backup,
   no second copy and no restore drill. Lose `vaults.csv` or `credentials.csv` and every
   user is locked out, even though their ciphertext survives. Add a scheduled copy to a
   second bucket or provider (ciphertext only, so this keeps zero knowledge), turn on
   object versioning or retention for the two CSV files, and test a restore.
   _Effort: 1 to 2 days._
4. **A Content-Security-Policy on desk.nexys.io.** Desk keeps the raw vault key in
   `sessionStorage` (or `localStorage` with "remember"), so a single XSS anywhere in nine
   apps, including the Mail HTML renderer, exfiltrates the whole vault. zk-store's own
   frontend already ships a strict CSP (`script-src 'self' 'wasm-unsafe-eval'`,
   `frame-ancestors 'none'`); the desk R2 Worker sends none. Add the same headers in
   `desk-r2-worker.js`, widening `connect-src` only for zk.nexys.io. _Effort: half a day
   plus testing every app._
5. **Billing that a customer can actually use.** The backend has `createCheckout`,
   `getSubscription` and the webhook, but Desk has no upgrade, plan or billing screen, and
   there is no way to cancel, change card or get invoices (add the Stripe Customer
   Portal). Decide what "Pro" buys in Desk (100 GB vs 1 GB; Mail addresses later) and show
   usage against the quota. Also decide what happens on lapse (read-only? deletion after
   N days?) and write it into the terms. _Effort: 3 to 5 days._
6. **Account deletion and data export.** There is no API to delete a vault (the OpenAPI
   has no such operation), which GDPR's right to erasure needs and which customers expect.
   Export exists piecemeal (download files from Drawers, .ics, .vcf), so "download
   everything as a zip" plus "delete my vault" closes it. _Effort: 2 to 3 days._

### P1: before advertising widely or taking more than a handful of paying users

7. **Monitoring and alerting.** Nothing watches zk.nexys.io or desk.nexys.io: no uptime
   check, no error reporting, no alert when `save failed` is logged (and that failure is
   silent: `schedule_sync` logs the error, but the client already got a 200 for the
   passkey it just registered). Add an external uptime monitor, Cloudflare Worker
   analytics/alerts, and make persistence failures fail the request or retry. Keep the
   no-access-logs promise by alerting on counts, not on per-request logs. _Effort: 1 day._
8. **Ship a properly signed Android app.** The APK is signed with the Expo template's
   public debug key. Anyone can build an "update" with that key that installs over a
   user's copy and reads their vault. Generate a real upload key, sign releases with it in
   CI, and go through Play Store review (privacy label, data-safety form). _Effort: 2 to 3
   days plus review time._
9. **Single-process scaling limits.** The backend is one in-memory process: on Workers,
   one Durable Object named `main` in one location serializes every request in the world.
   Credentials and vaults are whole CSV files rewritten on each change. That's fine for
   hundreds of users and probably low thousands, but it's a hard ceiling and a single point
   of failure. Before growth: confirm the Workers Paid plan (the free plan's 100,000
   requests a day can be hit by one busy co-editing session), load-test the Durable
   Object, and plan a move of credentials and vaults to the Durable Object's SQLite or D1.
   _Effort: load test 1 day; migration 1 to 2 weeks when needed._
10. **Honest security claims.** The hosted MCP endpoint and the S3-compatible API decrypt
    on the server for the lifetime of a grant. That's documented in the README but must
    also be in the privacy policy and marketing, or "zero knowledge" becomes a misleading
    claim. Same for metadata Cloudflare sees (IP, paths, sizes, timing).
11. **Support channel and status page.** A support email that someone answers, a simple
    status page, and a recovery story that's explained up front: with zero knowledge, a
    lost passkey **and** a lost recovery phrase means the data is gone, and support can't
    help. Put that in onboarding and the terms.
12. **Repository licensing and naming.** Neither repo has a `LICENSE` file. zk-store
    declares MIT in its manifests (fine for an open core); Desk declares nothing and is
    still named `eurosheets` in `package.json` and the README. Decide whether Desk is
    proprietary, add the file, and generate a third-party notices file for the bundle and
    the apps. Check "Desk" for trademark conflicts before spending on marketing.

### Before selling to businesses

13. **Independent security audit** of the crypto (`packages/crypto`, the WebAuthn verifier,
    sharing and live channels) and a pen test of the web app. Businesses will ask; so will
    any press coverage of a "zero-knowledge" claim.
14. **Teams:** organisations, admin roles, shared vaults with seats, SSO, offboarding
    (rotate keys when someone leaves), a user directory with verified public keys (today
    Contacts keys are pasted by hand, so Messages and sharing trust whoever holds the link
    and whatever name they type).
15. **Contracts:** DPA, SLA, data residency (R2 location hint or EU jurisdiction), invoicing
    with VAT, and a security page / questionnaire answers.
16. **Desktop coverage:** macOS and Windows builds (signed and notarized), and iOS.
    Today the desktop app is a Linux `.deb` only.

## Feature completeness against mainstream alternatives

| App      | State                                                                                                                                                    | Gap that will stop a buyer                                                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cells    | Strong: formulas (IronCalc), charts, conditional formatting, validation, named ranges, comments, autosum, xlsx import/export with ongoing fidelity work. | xlsx fidelity on complex files, pivot tables, large-sheet performance. Co-editing: conflicts, undo after remote edits, >2 editors and reconnect are open in the backlog.                     |
| Letter   | Good for letters and reports: styles, tables, images, headers/footers, footnotes, ToC, track changes, docx import/export.                                | docx fidelity, comments-in-docx round-trip, same co-editing hardening as Cells.                                                                                                              |
| Drawers  | Upload, folders, preview, trash, zip download, versioning on the server.                                                                                 | Upload progress/cancel, share links from Drawers, Starred/Recent, details panel (all in the backlog).                                                                                        |
| Notes    | Simple, synced through the vault.                                                                                                                        | Fine for the "stock notes app" goal; no sharing or attachments.                                                                                                                              |
| Calendar | Month/week/day, repeats, .ics import/export, synced.                                                                                                     | No reminders/notifications, no invitations to other people, no CalDAV sync with phones' native calendars.                                                                                    |
| Messages | E2E chats over shares, live typing and read markers.                                                                                                     | No push or background notifications (a chat app without them won't retain users), no attachments, no verified identities.                                                                    |
| Contacts | vCard with public keys.                                                                                                                                  | Keys pasted manually, no "my key" card, nothing uses the keys yet.                                                                                                                           |
| Mail     | Full client in the browser: MIME, threads, search, spam filter, HTML in a sandboxed frame.                                                               | **Can't receive or send yet.** The server side in `docs/MAIL_ZK_STORE.md` (deposit inbox, send relay, addresses, domains) isn't built; estimate 1.5 to 2 weeks. Don't sell Mail until it is. |
| Boards   | Whiteboard.                                                                                                                                              | Not assessed in depth.                                                                                                                                                                       |

Note: `BACKLOG.md` still lists "Notes: save to the vault" and "Calendar: save to the vault"
as open, but the README and code show both are done. Tick them off.

**Recommendation on scope:** launch the paid tier on the core that's ready (Cells, Letter,
Drawers, Notes, Calendar, storage quota) and label Messages, Contacts and Mail as preview.
Charging for Mail before it can send and receive invites refunds.

## Nice-to-haves (after the first paying users)

- Push notifications for Messages and Calendar (web push via the vault live channel or a
  sealed notification relay).
- "Remember this device" using a non-extractable WebCrypto key in IndexedDB instead of a
  raw key in `localStorage`.
- Raise `userKey` from AES-128 to AES-256 for marketing parity ("256-bit everywhere"); 128
  is not a weakness today.
- Product analytics that respect the no-tracking promise (aggregate counters only, opt-in).
- Onboarding flow that forces the recovery phrase to be saved and checked.
- Reproducible builds and published hashes for the web bundle, so the "we can't read your
  data" claim can be verified.
- Referral or family plan, annual pricing.

## Suggested order

1. **This week:** merge PR #100 with its secrets (P0-1), turn on R2 backups (P0-3), add
   CSP headers (P0-4), add uptime monitoring (P1-7). These protect current beta users.
2. **Next 2 to 3 weeks:** terms, privacy policy and imprint (P0-2), billing screen and
   portal (P0-5), delete and export (P0-6), signed APK (P1-8), LICENSE and notices (P1-12).
3. **Then open paid signups** for individuals with Messages, Contacts and Mail marked
   preview, and in parallel build the Mail server side and plan the security audit.
