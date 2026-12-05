# Mail on ZK Store

**Status:** built on both sides. ZK Store's mail (zk-store `packages/backend-rs/src/routes/mail.rs`,
SDK `packages/client/src/mail.ts`) is live on zk.nexys.io; Desk Mail (`apps/mail`) uses it.
Section 5 lists what ZK Store doesn't do yet.

- **Desk (`apps/mail`)** is the whole mail client. It parses MIME, sanitises HTML, threads
  conversations, searches and runs the spam filter, all in the browser. It keeps every
  message and its own index as encrypted files in the vault.
- **ZK Store** does what a browser can't: owns the domains (`MAIL_DOMAINS`, `nexys.io` on
  zk.nexys.io), takes mail in from the internet while nobody's online, seals it, and sends
  mail out through Cloudflare Email Service.

## 1. The shape of it

```
 sender ──SMTP──▶ Cloudflare Email Routing ──▶ zk-store Worker email() handler
                                                  │ seal(mailbox public key, raw)
                                                  ▼
                                   ZK Store: sealed blob in the vault, can't open it
                                                  │
 Desk Mail (browser, vault unlocked)              │
   GET /mail/mailboxes            addresses + private keys wrapped by the vault key
   GET /mail/{address}/messages?folder=inbox&since=…  ◀──┘
   GET /mail/{address}/messages/{id}   → open with the address's private key,
                                         save the .eml as a vault file, index it
   DELETE /mail/{address}/messages/{id}  only when deleted for good in Desk

   POST /mail/send (JSON parts) ──▶ Cloudflare Email Service ──▶ recipient
                                    (+ a sealed copy in the mailbox's sent folder)
```

## 2. Addresses (account discovery)

There's no separate mail account: **the vault is the account.** Whatever device has the
vault open has the vault token, which reaches every address the vault claimed.

- **Finding them.** `GET /mail/mailboxes` (vault token) answers `{ domains, mailboxes:
[{ address, publicKey, wrappedSecret, createdAt }] }`. `domains` is where addresses can
  be claimed. A server without mail answers 404, and Mail runs on vault `.eml` files only.
- **Claiming** (Mail settings): Desk makes an X25519 key pair (`seal.ts`, WebCrypto), wraps
  the private key with the vault key (AES-GCM, the SDK's `wrapKey`) and sends
  `POST /vault/mailbox { address, publicKey, wrappedSecret }`. First come, first served;
  reserved names can't be claimed; 5 per vault by default. Claiming on zk.nexys.io's own
  web app works the same, and Desk picks those addresses up.
- **Giving one up**: `DELETE /vault/mailbox/{address}`. ZK Store deletes the mail it holds
  for it and anyone can claim it again. Copies already in the vault stay.
- **Other devices** get the same `wrappedSecret` and unwrap it with the vault key: nothing
  to set up per device.

## 3. Receiving

Each message is sealed to its address's public key as it arrives (headers sealed again
separately, for list views; Desk doesn't use those). The sealed box is ZK Store's format
(zk-store `packages/crypto/src/lib.rs`), implemented in `apps/mail/seal.ts` with WebCrypto
and checked against ZK Store's own WASM build in `__tests__/seal.test.ts`:

```
box = ephemeral X25519 public (32) | iv (12) | AES-256-GCM ciphertext+tag
key = HKDF-SHA256(ikm = X25519(ephemeral, recipient), salt = "zk-store-seal-v1",
                  info = "zk-store-seal-v1" | ephemeral public | recipient public)
```

On unlock and on "Check mail", for each address: list `inbox` (with `since` the newest one
seen in this session), and for every id not in the index fetch it, open it, save
`Mail/zk_{id}.eml` and index it as `zk_{id}` with `remote: { address, id }`. ZK Store keeps
its sealed copy, so programs holding a mail key (`zkmk_…`) still see the mail; deleting
for good in Desk deletes both.

## 4. Sending

`POST /mail/send { from, fromName, to, cc, bcc, subject, text, inReplyTo, references }`
as one of the vault's addresses. Desk sends `In-Reply-To`/`References` with angle
brackets so replies thread. ZK Store keeps a sealed copy in the address's `sent` folder;
Desk keeps its own `out_{uuid}.eml` in the vault (with a `remote` pointer to that copy) and
doesn't fetch `sent`. 429 means the hourly limit (100 per vault), 501 a server with no mail
provider.

## 5. Gaps on the ZK Store side

What Desk would use next, most useful first:

1. **Send a built message.** `POST /mail/send` with `Content-Type: message/rfc822` (or a
   `raw` field): the bytes Desk built, passed through unchanged, recipients from the
   JSON/query (`to`, `cc`, `bcc`), `From` checked against the caller's mailboxes, the sealed
   sent copy made from those bytes. Without it Desk can't send PGP/MIME (the subject
   hidden inside), can't add the `Autocrypt` header that hands out your key, and Compose
   can't get attachments. Worth checking whether Email Service's binding
   takes raw MIME the way Email Routing's `EmailMessage` does.
2. **New-mail notice** on the vault's live channel (the one versions and shares use):
   `{ type: "mail", address, id }` after a message is stored, so Desk fetches at once
   instead of on unlock and "Check mail".
3. **Paging** for `GET /mail/{address}/messages` (`limit`, `before`). It returns the whole
   index today, which is fine for now and slow for a mailbox with years of mail.
4. **Custom domains** (Postbox had them): claim a domain, show the DNS records, verify.

## 6. Files in the vault

| File                                       | What it is                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `Mail/Mailbox.json` (docId `desk-mailbox`) | The index: one entry per message (see `MailMessage` in `apps/mail/mailbox.ts`). Saved a moment after each change. |
| `Mail/{id}.eml` (docId `mail-{id}`)        | One raw message each, as received or sent. Written once.                                                          |
| any other `*.eml` in the vault             | Indexed as inbox messages: what Postbox's Worker writes and files uploaded in Drawers.                            |

Message ids: `zk_{id}` (from ZK Store), `out_{uuid}` (sent here), `im_{uuid}` (imported),
`vf_{vault file id}` (any other .eml found in the vault). Two devices merge the index per
message, newest `updatedAt` wins; deleting for good leaves a `deleted` marker so no device
fetches it again.

## 7. OpenPGP between people (client only)

Sealing protects mail while it waits on ZK Store. OpenPGP protects it the whole way from
sender to recipient. It's all in the client (`apps/mail/pgp.ts`, `apps/mail/secureMail.ts`),
with two rules for whatever sends and receives:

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
Desk key), the text is signed and encrypted to the recipients and to yourself (so Sent
stays readable). Bcc recipients get anonymous key IDs. Through ZK Store today this goes as
**inline** OpenPGP with the subject in the clear, and with no Autocrypt header, because
`POST /mail/send` takes a message's parts, not a built message (section 5).
`buildSecureEml` (RFC 3156 PGP/MIME, the real Subject inside as RFC 9788 protected
headers, `Autocrypt: addr=…; prefer-encrypt=mutual; keydata=…` on every message) is kept
for when ZK Store takes a raw message.

**Reading.** PGP/MIME encrypted and signed, and inline `BEGIN PGP MESSAGE` / `BEGIN PGP
SIGNED MESSAGE`. A sender's Autocrypt key is saved on their contact the first time
(trust on first use); a different OpenPGP key later is never swapped in without asking.
