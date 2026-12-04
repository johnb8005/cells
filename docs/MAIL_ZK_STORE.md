# Mail on ZK Store: interfaces and new endpoints

**Status:** proposal. The client side is built (`apps/mail`); the ZK Store side described
here doesn't exist yet. **Audience:** whoever builds the mail endpoints in
[zk-store](https://github.com/johnb8005/zk-store).

Mail is Postbox (johnb8005/postbox) moved into Desk. The split agreed for the port:

- **Desk (`apps/mail`, this repo)** is the whole mail client. It parses MIME, sanitises HTML,
  threads conversations, searches and runs the spam filter, all in the browser. It keeps
  every message and its own index as encrypted files in the vault.
- **ZK Store** does only what a browser can't: take mail in from the internet while
  nobody's online, send mail out, and own the domain and address setup. It never keeps
  readable mail.

Postbox's Raspberry Pi service (Rust, SQLite, oRPC) goes away. Its jobs move as follows:

| Postbox piece                                                  | Where it goes                                                           |
| -------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `worker/` Email Routing Worker                                 | ZK Store receiving: seals each message and deposits it (below)          |
| `crates/postbox/src/sync.rs` (import, MIME parsing, threading) | `apps/mail/mime.ts`, `mailbox.ts`, `mailStore.ts`                       |
| `sanitize.rs`                                                  | `apps/mail/sanitize.ts` + the sandboxed iframe in `HtmlBody.tsx`        |
| `spam.rs` (naive Bayes)                                        | `apps/mail/spam.ts`; the model is rebuilt from the marks in the mailbox |
| SQLite FTS5 search                                             | `listMessages()` over the index in `mailbox.ts`                         |
| `send.rs` (Cloudflare Email Sending)                           | ZK Store send relay (below)                                             |
| `zk.rs` (vault key stored on the Pi)                           | Gone. No server holds the vault key any more.                           |
| `web/` React client, oRPC contract                             | `apps/mail/MailApp.tsx`, `ComposeDialog.tsx`, `mailServer.ts`           |

## 1. The shape of it

```
 sender ──SMTP──▶ Cloudflare Email Routing
                         │ email() handler: whole raw message
                         ▼
               Mail-slot Worker (zk-store)         looks up the address,
                         │ seal(publicKey, raw)     seals to the vault's public key
                         ▼
        POST /mail/deposit/{inboxId}  ──▶  ZK Store: stores the envelope,
                                           can't open it, can't show it to anyone
                                           but the vault's own token
                                                     │
 Desk Mail (browser, vault unlocked)                 │
   GET /vault/mail/inbox ◀───────────────────────────┘
   GET /vault/mail/inbox/{id}   → open with the private key (only in the vault)
   save the .eml as a vault file, save the index, then
   DELETE /vault/mail/inbox/{id}

   POST /vault/mail/send  ──▶  ZK Store relay ──▶ Cloudflare Email Sending ──▶ recipient
```

What's new on the server, in short:

1. A **mail key** per vault: an X25519 public key the server publishes to the receiver. The
   private key never leaves the vault.
2. A **sealed inbox**: a write-only deposit endpoint for the receiver, and list / get /
   delete for the vault's own token.
3. **Addresses and domains**: which addresses deliver to which vault, and which may send.
4. A **send relay** that hands a message built in the browser to Cloudflare Email Sending.

## 2. What stays in the vault (client side, no server work)

Everything below lives in the vault's `Mail/` folder as ordinary encrypted vault files,
written with the existing blob and tree routes. The server sees only ciphertext and sizes.

| File                                                                     | What it is                                                                                                                                                                                                                              | Written by                                                                     |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `Mail/Mailbox.json` (docId `desk-mailbox`)                               | The index: one entry per message with sender, recipients, subject, snippet, the first 4,000 characters of text (for search and spam), folder, read/starred flags, spam mark and thread id. See `MailMessage` in `apps/mail/mailbox.ts`. | Mail, a moment after each change (`VaultDocSync`)                              |
| `Mail/{id}.eml` (docId `mail-{id}`)                                      | One raw message each, exactly as received or sent. Written once, never changed.                                                                                                                                                         | Mail, when it takes a message from the sealed inbox, sends one, or imports one |
| `Mail/Mail key {fingerprint}.json` (docId `desk-mail-key:{fingerprint}`) | The mail key pair: private key as a JWK, public key in base64.                                                                                                                                                                          | Mail, the first time it sees a server with mail and no key                     |
| any other `*.eml` in the vault                                           | Mail indexes these too, as inbox messages. That covers what Postbox's Worker writes today (`inbox/YYYY/MM/{ulid}.eml`) and files uploaded in Drawers.                                                                                   | anyone                                                                         |

Message ids in the index: `in_{inbox id}` (from the sealed inbox), `out_{uuid}` (sent here),
`im_{uuid}` (imported), `vf_{vault file id}` (any other .eml found in the vault).

Two devices on one vault each save the whole index; when Mail opens it merges the vault's
copy with what's on screen, per message, newest `updatedAt` wins (`mergeMailboxes`).
Deleting for good leaves a `deleted` marker so the other device drops it too. The spam
model isn't stored: it's rebuilt from the messages marked spam or not spam, so it never
needs merging.

**Rotating the vault key** keeps all of this: file keys are re-wrapped, nothing is
re-encrypted, and the mail key file comes along. The mail key itself doesn't rotate with
the vault key (see section 9).

## 3. Sealed envelope format

Implemented in `apps/mail/seal.ts` (WebCrypto only: X25519, HKDF, AES-GCM). The receiver
must produce exactly this; `apps/mail/__tests__/seal.test.ts` is the reference.

```
envelope = "ZKM1"                       4 bytes, magic and version
         | ephemeral X25519 public key   32 bytes
         | iv                            12 bytes, random
         | AES-256-GCM ciphertext + tag  rest

shared   = X25519(ephemeral private, recipient public)
key      = HKDF-SHA256(ikm  = shared,
                       salt = ephemeral public || recipient public,
                       info = "zk-store mail v1")             → 32 bytes, AES-256-GCM
aad      = "ZKM1" || ephemeral public key
plaintext = the raw RFC 5322 message, byte for byte
```

The algorithm name used on the wire is `X25519-HKDF-SHA256-AES256GCM`. A later version
gets a new magic (`ZKM2`) and a new name; the client refuses what it doesn't know.

Workers have WebCrypto X25519, so the receiver can import `seal()` from a shared package
or copy its 40 lines. The Rust side, if it ever seals, uses `x25519-dalek` + `hkdf` +
`aes-gcm` (the crypto crate already has the last two).

## 4. New endpoints

All `/vault/mail*` routes take the existing vault token (`Authorization: Bearer …`, the
`vaultToken` security scheme), so they only ever act on the caller's own vault. JSON in and
out unless said otherwise; errors use the existing `{ "error": "…" }` body. Clients read
`404` on `GET /vault/mail` as "this server has no mail" and fall back to vault files only,
so a server without these routes keeps working with Desk.

Types (TypeScript as in `apps/mail/mailServer.ts`; the OpenAPI schema should match):

```ts
interface MailStatus {
  publicKey: string | null; // base64, 32 bytes; null until set
  algorithm: string | null; // "X25519-HKDF-SHA256-AES256GCM"
  addresses: { address: string; canSend: boolean }[];
  sending: boolean; // this server can relay mail for this vault
  waiting: number; // envelopes in the inbox
}
interface InboxItem {
  id: string;
  size: number;
  receivedAt: number;
} // id: ULID, receivedAt: ms
```

### 4.1 Status and key

**`GET /vault/mail`** → `200 MailStatus`. Always answers for a vault, set up or not.

**`PUT /vault/mail/key`** with `{ publicKey, algorithm, replace?: boolean }` → `200 MailStatus`.

- Sets the vault's mail public key. `publicKey` must decode to 32 bytes and `algorithm`
  must be the one above (`400` otherwise).
- Without `replace: true`, refuses with `409` when a _different_ key is already set
  (setting the same key again is a no-op). This is what keeps two devices from racing:
  the client saves its private key in the vault first, then publishes; the loser of a race
  gets `409`, re-reads the status and uses the key file that matches.
- `replace: true` is for "I lost the key, start over": envelopes already in the inbox stay
  sealed to the old key and become unreadable, so the server should delete them and say
  how many in the response (`dropped: n`). The client asks the person before doing it
  (not built yet).
- Stored server-side at `mail/{vaultId}`, a key no blob route reaches, like `shares/` and
  `grants/`.

### 4.2 Sealed inbox (the vault's side)

**`GET /vault/mail/inbox?after={id}&limit={n}`** → `200 { items: InboxItem[], next: string | null }`

Oldest first, by ULID. `limit` defaults to 100, at most 500. `next` is the last id when
more remain.

**`GET /vault/mail/inbox/{id}`** → `200 application/octet-stream`, the envelope bytes. `404` if gone.

**`DELETE /vault/mail/inbox/{id}`** → `204`. `404` if already gone (clients treat it as
done: another device took it).

The client only deletes after both the `.eml` file and the index entry are saved in the
vault, so a crash in between costs a re-download, never a message. Ids are what makes that
idempotent: `in_{id}` is the message's id in the index, and the `.eml` is saved under docId
`mail-in_{id}`, so a second try replaces rather than duplicates.

Storage: `mailin/{vaultId}/{ulid}`, outside the blob namespace, counted in the vault's
`usage/{vaultId}` like other server-held records. Envelopes count toward the quota until
taken.

### 4.3 Deposit (the receiver's side)

**`POST /mail/deposit/{inboxId}`**, body: the envelope (`application/octet-stream`),
`Authorization: Bearer {deposit secret}` → `202 { id }`.

- Write-only. The deposit secret can't list, read or delete anything, can't touch the
  vault's files, and never sees a key. It's not a vault token: it's a server-to-server
  secret held by the mail-slot Worker (one secret for the Worker, set with
  `wrangler secret put`, checked in constant time).
- `inboxId` is an opaque random id for the vault's inbox (not the vault id), so the
  receiver never learns vault ids. It comes from the address lookup below.
- The server checks the body starts with `ZKM1` and is under the size limit (32 MB;
  Cloudflare Email Routing caps messages at 25 MB, sealing adds 64 bytes). It can't check
  more, by design.
- Refuses with `413` over the size limit, `507` when the vault is over its storage quota
  (the Worker then rejects the message so the sender gets a bounce instead of silent
  loss), `429` past a per-inbox hourly rate.
- After storing, the server sends a notice on the vault's live channel so an open Mail app
  fetches at once instead of waiting for its two-minute check (see 4.6).

**`GET /mail/route/{address}`**, same deposit secret → `200 { inboxId, publicKey, algorithm }` or `404`.

What the Worker asks before sealing. `404` means "no such address": the Worker calls
`message.setReject("No such user")`. A vault with addresses but no key yet gets `409`, and
the Worker rejects with a temporary failure so the sender retries later.

### 4.4 Addresses and domains

An address delivers to exactly one vault. A domain is the unit of setup: DNS records point
it at Cloudflare Email Routing (receiving) and authorise Cloudflare Email Sending (sending).

**`GET /vault/mail/domains`** → `200 { domains: MailDomain[] }`

```ts
interface MailDomain {
  domain: string;
  status: "pending" | "active" | "failed";
  records: { type: string; name: string; value: string; priority?: number }[];
}
```

**`POST /vault/mail/domains`** `{ domain }` → `201 MailDomain` (status `pending`, with the
MX, SPF, DKIM, DMARC and ownership TXT records to add). `409` if another vault has it.

**`POST /vault/mail/domains/{domain}/verify`** → `200 MailDomain`. Checks the records
(DNS-over-HTTPS from the server), and on success adds the domain to the Cloudflare zone's
Email Routing (catch-all to the mail-slot Worker) and to Email Sending.

**`DELETE /vault/mail/domains/{domain}`** → `204`. Removes its addresses too.

**`POST /vault/mail/addresses`** `{ address }` → `200 MailStatus`. The domain must be one of
this vault's active domains, or a shared domain the server offers (for the hosted instance,
for example `{name}@{some desk domain}`, first come first served). `409` if taken.

**`DELETE /vault/mail/addresses/{address}`** → `200 MailStatus`.

`canSend` on an address is true when its domain is active for Email Sending.

Stored at `mail/{vaultId}` (the vault's mail record: key, inbox id, domains, addresses) and
`mailroute/{address}` → `{ vaultId, inboxId }` for the lookup. The address-to-vault map is
metadata the server must hold to route mail; it's the one new thing the host learns.

A first version can skip custom domains: one shared domain the operator sets up once by
hand, and `POST /vault/mail/addresses` handing out names on it. Of this section the client uses
only the address routes today (Mail settings lists, adds and removes addresses).

### 4.5 Send relay

**`POST /vault/mail/send`**

```ts
// request
{ from: string;          // must be one of this vault's addresses with canSend
  recipients: string[];  // envelope recipients: To, Cc and Bcc together, 1..50
  eml: string }          // the whole message, CRLF, built in the browser (buildEml in mime.ts)
// response 200
{ messageId: string; delivered: string[]; queued: string[]; permanentBounces: string[] }
```

- The server checks `from` belongs to the vault and can send, that the `From:` header in
  `eml` has that same address, the recipient count, the size (10 MB), and an hourly and
  daily send limit per vault. It does not otherwise read or change the message (Bcc is
  already left out of the headers by the client).
- It hands the message to Cloudflare Email Sending (what Postbox's `send.rs` does today)
  and returns the provider's per-recipient result. `502` if the provider fails outright.
- The server necessarily sees the outgoing message in clear while relaying (SMTP is
  plaintext to the recipient's server). It must not store or log it. The copy in Sent is
  saved by the client, in the vault.
- DKIM signing happens at Cloudflare Email Sending for the domain.

### 4.6 New mail notice

When a deposit lands, the server sends a signal on the vault's own live channel
(`GET /vault/live`, channel `mail`): `{ "type": "signal", "from": "server", "data": "" }`
with no content, just "something arrived". Open Mail apps fetch the inbox when they see it.
This is optional for a first version; Mail checks every two minutes while open and when
the tab comes back to the front. (The client doesn't listen for it yet.)

## 5. The mail-slot Worker

Postbox's `worker/src/index.ts`, changed to never hold a vault key:

```ts
async email(message, env) {
  const route = await fetch(`${env.ZK_BASE_URL}/mail/route/${encodeURIComponent(message.to)}`,
                            { headers: { Authorization: `Bearer ${env.DEPOSIT_SECRET}` } });
  if (route.status === 404) return message.setReject("No such user");
  if (!route.ok) throw new Error("route lookup failed");          // Email Routing retries
  const { inboxId, publicKey } = await route.json();
  const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
  const envelope = await seal(fromBase64(publicKey), raw);        // apps/mail/seal.ts
  const res = await fetch(`${env.ZK_BASE_URL}/mail/deposit/${inboxId}`, {
    method: "POST", body: envelope,
    headers: { Authorization: `Bearer ${env.DEPOSIT_SECRET}` } });
  if (res.status === 413) return message.setReject("Message too large");
  if (!res.ok) throw new Error(`deposit failed: ${res.status}`);  // retry or bounce, never drop
}
```

It can live in `packages/backend-worker` if that Worker gains an `email` handler, or as its
own small JS Worker next to it. Either way Cloudflare sees the plaintext only in memory
while it's being sealed, which is unavoidable for mail from the internet; nothing readable
is stored anywhere.

## 6. What the client does, step by step

`apps/mail/mailStore.ts`:

1. **Open** (vault unlocked): read `Mail/Mailbox.json`, merge it with what's on screen,
   index any `.eml` in the vault not in it yet, then `GET /vault/mail`.
2. **Key**: list the vault's `desk-mail-key:*` files. If one matches `publicKey`, use it. If
   the server has no key, make a pair, save it to the vault, then `PUT /vault/mail/key`. If
   the server's key matches no file, show "Your mail is sealed to a key that isn't in this
   vault" and don't touch it.
3. **Fetch**: for each inbox item, get the envelope, open it, parse it, save the `.eml`,
   add it to the index (the spam filter may file it under Spam), save the index, then
   delete the envelope. Repeats every two minutes while open.
4. **Send**: build the message (`buildEml`: UTF-8 plain text, `In-Reply-To` and
   `References` for replies), `POST /vault/mail/send`, then save the `.eml` and index it in
   Sent.

## 7. Security notes

- The vault key never leaves the browser. Postbox's design stored it on the Pi and in the
  Worker; that's gone.
- The mail private key is a vault file. Anyone who can read the vault can read the mail,
  and nobody else can, including the server, Cloudflare at rest, and access keys that don't
  reach `Mail/`.
- Access keys (grants) and S3 credentials scoped to `Mail/` can read mail through the
  server-side decryption those features already do. Worth a warning in the access-key UI.
- Replay: a deposit is append-only and ids are server-made ULIDs, so replaying an
  envelope at most duplicates a message; the client dedupes by `Message-ID` only for
  threading, not storage (acceptable).
- Forward secrecy: none. The mail key is long-lived; a stolen vault opens all past mail.
  Same as every other vault file.
- HTML mail is cleaned three times on the client (sanitiser, empty-script sandbox, CSP
  that blocks every fetch unless the reader chooses "Load images").

## 8. Rollout

1. zk-store: `GET /vault/mail`, `PUT /vault/mail/key`, the inbox routes, deposit and route
   lookup, with one shared domain set up by hand. Port the Worker. This alone makes
   receiving work in Desk.
2. zk-store: send relay on the shared domain.
3. zk-store: custom domains (DNS records, verify, Email Routing and Sending APIs).
4. Desk: listen for the live notice; a "start over with a new key" action; domain setup UI.

Until step 1 ships, Desk Mail works on `.eml` files in the vault, so a Postbox Worker
running with `ZK_VAULT_KEY` (what Postbox does today) already feeds it.

## 9. Open questions

- **Mail key rotation.** Rotating the vault key could also make a new mail key (publish
  with `replace: true` after draining the inbox). Not needed for a first version.
- **Big mailboxes.** The index is one file; at roughly 1 KB per message that's 10 MB at
  10,000 messages, saved after each change. Past that, split it by year
  (`Mailbox 2026.json`) with a small top-level file.
- **Attachments.** Kept inside each `.eml`. Large ones mean reading a large file to show a
  message; splitting attachments out into their own vault files is possible later.
- **Search beyond the index.** Search covers the first 4,000 characters of each message.
  Full-text over whole bodies would need an encrypted inverted index in the vault.

## 10. OpenPGP between people (client only)

The sealed inbox protects mail while it waits on ZK Store. OpenPGP protects it the whole
way from sender to recipient. It's all in the client (`apps/mail/pgp.ts`,
`apps/mail/secureMail.ts`); the server work above doesn't change, with two rules for the
relay and the receiver:

- **Pass messages through byte for byte.** No footers, no re-encoding, no rewrapping of
  `multipart/signed` or `multipart/encrypted` bodies: a changed byte breaks a signature.
- **Keep every header,** in particular `Autocrypt:`. It carries the sender's public key and
  is how people learn each other's keys without doing anything.

**Your Desk key is your OpenPGP key.** The Desk key (`packages/people/identity.ts`) is an
ECDSA P-256 pair, which OpenPGP supports natively. Mail wraps it as an OpenPGP v4 key:

| OpenPGP key          | What it is                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| primary, ECDSA P-256 | the Desk key itself (certify, sign)                                                                 |
| subkey, ECDH P-256   | derived: `t = SHA-256("Desk OpenPGP encryption subkey v1" ‖ Q) mod n`, `d' = d + t`, `Q' = Q + t·G` |

Both carry a fixed creation time (2025-01-01), so the fingerprint is a pure function of the
Desk public key. Because `Q'` needs only the public key, anyone with your Desk key in
Contacts can encrypt to you with no key exchange. Nothing new is stored in the vault.

**Sending.** With a key for every recipient (their OpenPGP key from Contacts, else their
Desk key), mail is signed and encrypted as RFC 3156 PGP/MIME, to the recipients and to
yourself (so Sent stays readable). The real Subject goes inside (RFC 9788 protected
headers); the outside says `...`. Bcc recipients get anonymous key IDs. Every message,
encrypted or not, carries `Autocrypt: addr=…; prefer-encrypt=mutual; keydata=…`.

**Reading.** PGP/MIME encrypted and signed, and inline `BEGIN PGP MESSAGE` / `BEGIN PGP
SIGNED MESSAGE`. A sender's Autocrypt key is saved on their contact the first time
(trust on first use); a different OpenPGP key later is never swapped in without asking.
