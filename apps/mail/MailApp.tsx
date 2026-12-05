import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Archive,
  ArrowLeft,
  BellRing,
  Download,
  Forward,
  Inbox,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Menu,
  Moon,
  Paperclip,
  PenSquare,
  RefreshCw,
  Reply,
  ReplyAll,
  Send,
  SlidersHorizontal,
  ShieldAlert,
  ShieldCheck,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  VaultButton,
  VaultConnectScreen,
  openVault,
  useVaultDialogOpen,
  useZkState,
} from "@desk/zk/ui/VaultConnect";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import type { Contact } from "@desk/people/contact";
import {
  AddToContactsButton,
  PersonAvatar,
  useContacts,
  useContactsFromVault,
} from "@desk/people/ui/People";
import { ComposeDialog, draftFor, type ComposeDraft } from "./ComposeDialog";
import { HtmlBody } from "./HtmlBody";
import {
  listMessages,
  thread,
  unreadCount,
  type Folder,
  type MailMessage,
} from "./mailbox";
import { mailStore, reconnect, type KeyLearned, type Trust } from "./mailStore";
import type { Address, ParsedMail } from "./mime";
import type { Security } from "./secureMail";
import { stats } from "./spam";
import {
  followMail,
  keepPhoneMailFresh,
  mailOnScreen,
  notificationPrefs,
  phoneNotificationsAvailable,
  setNotificationPrefs,
  startPhoneMail,
  stopPhoneMail,
} from "./phoneNotify";
import {
  askNotificationPermission,
  notificationStatus,
  type AppNotificationStatus,
} from "@desk/platform/appNotifications";
import "./MailApp.css";

const FOLDER_ITEMS: { id: Folder; label: string; icon: typeof Inbox }[] = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "sent", label: "Sent", icon: Send },
  { id: "archive", label: "Archive", icon: Archive },
  { id: "spam", label: "Spam", icon: ShieldAlert },
  { id: "trash", label: "Trash", icon: Trash2 },
];

/** How often to look for new mail while the app is open and visible. */
const CHECK_EVERY = 2 * 60_000;

function useMail() {
  return useSyncExternalStore(mailStore.subscribe, mailStore.getState);
}

/** Who an address is: the contact with that email, if there is one. */
type People = (address: string) => Contact | null;

function usePeople(): People {
  const contacts = useContacts();
  return useMemo(() => {
    const byEmail = new Map<string, Contact>();
    for (const c of contacts)
      for (const e of c.emails) {
        const key = e.value.trim().toLowerCase();
        if (!byEmail.has(key)) byEmail.set(key, c);
      }
    return (address: string) => byEmail.get(address.toLowerCase()) ?? null;
  }, [contacts]);
}

/** The contact's name for an address, else the name the mail gave. */
function nameOf(a: Address, people: People): string {
  const c = people(a.address);
  return (c && (c.name.trim() || null)) ?? a.name ?? a.address;
}

/** "Ada Lovelace <ada@example.com>", with the contact's name when known. */
function labelOf(a: Address, people: People): string {
  const name = nameOf(a, people);
  return name === a.address ? a.address : `${name} <${a.address}>`;
}

export function formatWhen(at: number, now = Date.now()): string {
  const d = new Date(at);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString())
    return d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  if (d.getFullYear() === today.getFullYear())
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="mail-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

function download(name: string, data: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data.slice()], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toDataUrl(bytes: Uint8Array, type: string): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:${type};base64,${btoa(bin)}`;
}

function Sidebar({
  folder,
  onFolder,
  onCompose,
  onSettings,
}: {
  folder: Folder;
  onFolder: (f: Folder) => void;
  onCompose: () => void;
  onSettings: () => void;
}) {
  const s = useMail();
  const spam = useMemo(() => stats(mailStore.spamModel()), [s.box]);
  const total = useMemo(
    () => Object.values(s.box.messages).filter((m) => !m.deleted).length,
    [s.box],
  );
  return (
    <aside className="mail-sidebar">
      <button
        className="mail-btn is-primary mail-compose-btn"
        onClick={onCompose}
      >
        <PenSquare size={16} /> Compose
      </button>
      <nav className="mail-folders" aria-label="Folders">
        {FOLDER_ITEMS.map(({ id, label, icon: Icon }) => {
          const unread =
            id === "inbox" || id === "spam" ? unreadCount(s.box, id) : 0;
          return (
            <button
              key={id}
              className={`mail-folder${folder === id ? " is-on" : ""}`}
              onClick={() => onFolder(id)}
              aria-current={folder === id ? "page" : undefined}
            >
              <Icon size={16} />
              <span>{label}</span>
              {unread > 0 && <span className="mail-count">{unread}</span>}
            </button>
          );
        })}
      </nav>
      <div className="mail-sidebar-foot">
        <div>
          {total} message{total === 1 ? "" : "s"}
        </div>
        <div title="Learns from your Spam / Not spam marks">
          {spam.active ? "Spam filter on" : "Spam filter learning"} ·{" "}
          {spam.spamTrained}/{spam.hamTrained}
        </div>
        <button className="mail-link" onClick={onSettings}>
          <SlidersHorizontal size={12} />{" "}
          {s.server === "ready"
            ? s.status?.addresses.length
              ? s.status.addresses[0]!.address
              : "Set up an address"
            : s.server === "none"
              ? "Receiving isn't set up"
              : "Mail settings"}
        </button>
      </div>
    </aside>
  );
}

function MessageRow({
  m,
  active,
  people,
  onOpen,
}: {
  m: MailMessage;
  active: boolean;
  people: People;
  onOpen: () => void;
}) {
  const sent = m.folder === "sent";
  const who = sent
    ? `To ${m.to.map((a) => nameOf(a, people)).join(", ")}`
    : nameOf(m.from, people);
  const face = sent ? m.to[0] : m.from;
  return (
    <button
      className={`mail-row${active ? " is-on" : ""}${m.isRead ? "" : " is-unread"}`}
      onClick={onOpen}
    >
      <PersonAvatar
        className="mail-row-avatar"
        contact={face ? people(face.address) : null}
        name={face ? (face.name ?? face.address) : "?"}
        size={36}
      />
      <div className="mail-row-top">
        <span className="mail-row-from">{who}</span>
        <span className="mail-row-when">{formatWhen(m.receivedAt)}</span>
      </div>
      <div className="mail-row-subject">
        {m.isStarred && <Star size={12} className="mail-star is-on" />}
        {m.spamScore !== null && m.spamScore >= 0.5 && (
          <span className="mail-badge" title="Spam score">
            {Math.round(m.spamScore * 100)}%
          </span>
        )}
        {m.pgp === "encrypted" && (
          <Lock size={12} className="mail-row-lock" aria-label="Encrypted" />
        )}
        {m.hasAttachments && <Paperclip size={12} />}
        <span>{m.subject ?? "(no subject)"}</span>
      </div>
      <div className="mail-row-snippet">{m.snippet}</div>
    </button>
  );
}

function Reader({
  m,
  dark,
  onBack,
  onOpen,
  onCompose,
  onToast,
}: {
  m: MailMessage;
  dark: boolean;
  onBack: () => void;
  onOpen: (id: string) => void;
  onCompose: (d: ComposeDraft) => void;
  onToast: (t: string) => void;
}) {
  const s = useMail();
  const [parsed, setParsed] = useState<ParsedMail | null>(null);
  const [security, setSecurity] = useState<Security | null>(null);
  const [trust, setTrust] = useState<Trust>("none");
  const [learned, setLearned] = useState<KeyLearned>("none");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setParsed(null);
    setSecurity(null);
    setTrust("none");
    setLearned("none");
    setFailed(false);
    mailStore
      .open(m.id)
      .then(async (o) => {
        if (cancelled) return;
        if (!o) return setFailed(true);
        setParsed(o.mail);
        setSecurity(o.security);
        // Trust first (as Contacts stands), then keep the key it carried
        const own = mailStore.sendAs().includes(m.from.address.toLowerCase());
        const t = await mailStore.trust(m.from.address, o.security);
        if (cancelled) return;
        setTrust(t);
        if (!own && m.folder !== "spam") {
          const l = await mailStore.learnKey(
            m.from.address,
            m.from.name,
            o.security,
          );
          if (!cancelled) setLearned(l);
        }
      })
      .catch(() => !cancelled && setFailed(true));
    if (!m.isRead) mailStore.setFlags([m.id], { isRead: true });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);

  const inline = useMemo(() => {
    const out: Record<string, string> = {};
    for (const a of parsed?.attachments ?? [])
      if (a.contentId && a.mimeType.startsWith("image/"))
        out[a.contentId] = toDataUrl(a.content, a.mimeType);
    return out;
  }, [parsed]);

  const conversation = useMemo(
    () => thread(s.box, m.threadId),
    [s.box, m.threadId],
  );
  const self = mailStore.sendAs();
  const people = usePeople();
  const sender = people(m.from.address);
  const mine = new Set(
    [...self, ...(s.status?.addresses.map((a) => a.address) ?? [])].map((a) =>
      a.toLowerCase(),
    ),
  );
  // Everyone on the message who isn't in Contacts yet (and isn't you)
  const strangers = [m.from, ...m.to, ...m.cc].filter(
    (a, i, all) =>
      !mine.has(a.address.toLowerCase()) &&
      !people(a.address) &&
      all.findIndex((b) => b.address === a.address) === i,
  );
  const body = parsed?.text ?? m.text;
  const files = (parsed?.attachments ?? []).filter(
    (a) => !a.inline || !a.contentId,
  );

  return (
    <article className="mail-reader">
      <header className="mail-reader-head">
        <button
          className="mail-icon-btn mail-back"
          onClick={onBack}
          aria-label="Back"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="mail-reader-actions">
          <button
            className="mail-icon-btn"
            title="Reply"
            aria-label="Reply"
            onClick={() => onCompose(draftFor("reply", m, body, self))}
          >
            <Reply size={18} />
          </button>
          <button
            className="mail-icon-btn"
            title="Reply all"
            aria-label="Reply all"
            onClick={() => onCompose(draftFor("replyAll", m, body, self))}
          >
            <ReplyAll size={18} />
          </button>
          <button
            className="mail-icon-btn"
            title="Forward"
            aria-label="Forward"
            onClick={() => onCompose(draftFor("forward", m, body, self))}
          >
            <Forward size={18} />
          </button>
          <span className="mail-sep" />
          {m.folder === "spam" ? (
            <button
              className="mail-btn is-small"
              title="Move to the inbox and teach the filter"
              onClick={() => {
                mailStore.markSpam([m.id], false);
                onToast("Moved to Inbox");
              }}
            >
              <ShieldCheck size={16} /> Not spam
            </button>
          ) : (
            <button
              className="mail-icon-btn"
              title="Spam (teaches the filter)"
              aria-label="Mark as spam"
              onClick={() => {
                mailStore.markSpam([m.id], true);
                onToast("Marked as spam");
                onBack();
              }}
            >
              <ShieldAlert size={18} />
            </button>
          )}
          <button
            className="mail-icon-btn"
            title={m.isStarred ? "Unstar" : "Star"}
            aria-label={m.isStarred ? "Unstar" : "Star"}
            onClick={() =>
              mailStore.setFlags([m.id], { isStarred: !m.isStarred })
            }
          >
            <Star
              size={18}
              className={m.isStarred ? "mail-star is-on" : "mail-star"}
            />
          </button>
          {m.folder !== "archive" && m.folder !== "trash" && (
            <button
              className="mail-icon-btn"
              title="Archive"
              aria-label="Archive"
              onClick={() => {
                mailStore.move([m.id], "archive");
                onToast("Archived");
                onBack();
              }}
            >
              <Archive size={18} />
            </button>
          )}
          {m.folder === "trash" ? (
            <>
              <button
                className="mail-btn is-small"
                onClick={() => mailStore.move([m.id], "inbox")}
              >
                <Inbox size={16} /> Restore
              </button>
              <button
                className="mail-icon-btn"
                title="Delete forever"
                aria-label="Delete forever"
                onClick={() => {
                  void mailStore.deleteForever([m.id]);
                  onToast("Deleted forever");
                  onBack();
                }}
              >
                <X size={18} />
              </button>
            </>
          ) : (
            <button
              className="mail-icon-btn"
              title="Trash"
              aria-label="Move to trash"
              onClick={() => {
                mailStore.move([m.id], "trash");
                onToast("Moved to Trash");
                onBack();
              }}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button
            className="mail-icon-btn"
            title="Download .eml"
            aria-label="Download .eml"
            onClick={async () => {
              const raw = await mailStore.readRaw(m.id);
              if (raw)
                download(
                  `${(m.subject ?? "message").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)}.eml`,
                  raw,
                  "message/rfc822",
                );
            }}
          >
            <Download size={18} />
          </button>
        </div>
      </header>
      <div className="mail-reader-scroll">
        <h1 className="mail-subject">{m.subject ?? "(no subject)"}</h1>
        <div className="mail-meta">
          <PersonAvatar
            className="mail-meta-avatar"
            contact={sender}
            name={m.from.name ?? m.from.address}
            size={40}
          />
          <div className="mail-meta-text">
            <div>
              <strong>{nameOf(m.from, people)}</strong>
              {nameOf(m.from, people) !== m.from.address && (
                <span className="mail-dim"> &lt;{m.from.address}&gt;</span>
              )}
            </div>
            <div className="mail-dim">
              to{" "}
              {m.to.map((a) => labelOf(a, people)).join(", ") ||
                "(no recipients)"}
              {m.cc.length > 0 &&
                ` · cc ${m.cc.map((a) => labelOf(a, people)).join(", ")}`}
            </div>
            <div className="mail-dim">
              {new Date(m.receivedAt).toLocaleString()}
            </div>
            {strangers.length > 0 && (
              <div className="mail-strangers">
                {strangers.slice(0, 4).map((a) => (
                  <span key={a.address} className="mail-stranger">
                    <span className="mail-dim">
                      {a.name ?? a.address}
                      {a === m.from ? " isn't in your contacts" : ""}
                    </span>
                    <AddToContactsButton
                      key={`${m.id}-${a.address}`}
                      name={a.name ?? ""}
                      email={a.address}
                      contactKey={
                        a === m.from && security?.autocrypt
                          ? {
                              value: security.autocrypt.armor(),
                              mediaType: "application/pgp-keys",
                              label: "OpenPGP",
                            }
                          : undefined
                      }
                      onAdded={(c) =>
                        onToast(`Added ${c.name || a.address} to Contacts`)
                      }
                    />
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        <SecurityBar
          m={m}
          security={security}
          trust={trust}
          learned={learned}
          signerName={nameOf(m.from, people)}
          onReplaceKey={async () => {
            if (!security) return;
            setLearned(
              await mailStore.learnKey(m.from.address, m.from.name, security, {
                replace: true,
              }),
            );
            setTrust(await mailStore.trust(m.from.address, security));
          }}
        />
        {security?.undecryptable ? (
          <p className="mail-undecryptable">
            <Lock size={16} /> {security.undecryptable}
          </p>
        ) : failed ? (
          <p className="mail-dim">
            This message's file isn't in your vault any more, or can't be read
            offline. What was indexed:
            <br />
            <br />
            {m.text}
          </p>
        ) : !parsed ? (
          <p className="mail-dim">
            <Loader2 size={16} className="mail-spin" /> Opening…
          </p>
        ) : parsed.html ? (
          <HtmlBody
            html={parsed.html}
            messageId={m.id}
            inline={inline}
            dark={dark}
          />
        ) : (
          <pre className="mail-text">{parsed.text}</pre>
        )}
        {files.length > 0 && (
          <div className="mail-attachments">
            {files.map((a, i) => (
              <button
                key={i}
                className="mail-attachment"
                onClick={() =>
                  download(
                    a.filename ?? `attachment-${i + 1}`,
                    a.content,
                    a.mimeType,
                  )
                }
              >
                <Paperclip size={14} />
                <span>{a.filename ?? `Attachment ${i + 1}`}</span>
                <span className="mail-dim">
                  {Math.max(1, Math.round(a.size / 1024))} KB
                </span>
              </button>
            ))}
          </div>
        )}
        {conversation.length > 1 && (
          <section className="mail-thread">
            <h2>Conversation · {conversation.length} messages</h2>
            {conversation.map((c) => (
              <button
                key={c.id}
                className={`mail-thread-item${c.id === m.id ? " is-on" : ""}`}
                onClick={() => onOpen(c.id)}
                disabled={c.id === m.id}
              >
                <span>{nameOf(c.from, people)}</span>
                <span className="mail-dim">{c.snippet}</span>
                <span className="mail-dim">{formatWhen(c.receivedAt)}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </article>
  );
}

/** What's known about a message's encryption and signature, in a line. */
function SecurityBar({
  m,
  security,
  trust,
  learned,
  signerName,
  onReplaceKey,
}: {
  m: MailMessage;
  security: Security | null;
  trust: Trust;
  learned: KeyLearned;
  signerName: string;
  onReplaceKey: () => void;
}) {
  const encrypted = security?.encrypted ?? m.pgp === "encrypted";
  if (
    !encrypted &&
    trust === "none" &&
    learned !== "saved" &&
    learned !== "changed"
  )
    return null;
  return (
    <div className="mail-security" role="status">
      {encrypted && !security?.undecryptable && (
        <span
          className="mail-chip is-good"
          title="Sent encrypted with OpenPGP: only its recipients can read it"
        >
          <Lock size={13} /> Encrypted
        </span>
      )}
      {trust === "verified" && (
        <span
          className="mail-chip is-good"
          title="Signed with the key Contacts has for this sender, and unchanged since"
        >
          <ShieldCheck size={13} /> Signed by {signerName}
        </span>
      )}
      {trust === "unverified" && (
        <span
          className="mail-chip"
          title="The signature is intact, but it's from a key Contacts didn't have for this sender. Compare fingerprints with them to be sure."
        >
          <ShieldCheck size={13} /> Signed · new key
        </span>
      )}
      {trust === "unknown" && (
        <span
          className="mail-chip"
          title="Signed with a key that isn't in Contacts"
        >
          <KeyRound size={13} /> Signed with a key you don't have
        </span>
      )}
      {trust === "bad" && (
        <span className="mail-chip is-bad">
          <ShieldAlert size={13} /> The signature doesn't match: this message
          may have been changed or forged
        </span>
      )}
      {learned === "saved" && (
        <span className="mail-dim">
          <KeyRound size={13} /> Their key is now in Contacts: your replies will
          be encrypted.
        </span>
      )}
      {learned === "changed" && (
        <span className="mail-chip is-warn">
          <KeyRound size={13} /> This message came with a different key than the
          one in Contacts.
          <button className="mail-link" onClick={onReplaceKey}>
            Use the new key
          </button>
        </span>
      )}
    </div>
  );
}

const groupFingerprint = (fp: string) =>
  fp.toUpperCase().match(/.{4}/g)!.join(" ");

/** Your OpenPGP key (your Desk key), to share or take to another mail app. */
const BLOCKED =
  "Android blocks Desk's notifications: allow them in Settings › Apps › Desk › Notifications, then try again.";

/** Turn notifications on: Android's permission, then the background check. */
async function turnOnPhoneNotifications(): Promise<AppNotificationStatus> {
  const allowed = await askNotificationPermission();
  if (allowed.permission !== "granted") throw new Error(BLOCKED);
  const prefs = setNotificationPrefs({
    mail: true,
    messages: true,
    offered: true,
  });
  return startPhoneMail(mailStore, { previews: prefs.previews }, allowed);
}

/** Notifications on this phone (the Android app only). */
function PhoneSection() {
  const s = useMail();
  const [prefs, setPrefs] = useState(notificationPrefs);
  const [status, setStatus] = useState<AppNotificationStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    notificationStatus()
      .then(setStatus)
      .catch(() => {});
  }, []);
  const hasAddress = !!s.status?.addresses.some((a) => a.open);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPrefs(notificationPrefs());
      setStatus(await notificationStatus().catch(() => null));
      setBusy(false);
    }
  };

  const mailOn = prefs.mail && !!status?.mail;
  return (
    <>
      <h3>Notifications on this phone</h3>
      <label className="mail-check">
        <input
          type="checkbox"
          checked={mailOn}
          disabled={busy || (!mailOn && !hasAddress)}
          onChange={(e) =>
            run(async () => {
              if (e.target.checked) await turnOnPhoneNotifications();
              else {
                setNotificationPrefs({ mail: false, offered: true });
                await stopPhoneMail(mailStore);
              }
            })
          }
        />
        New mail, even when Desk is closed
      </label>
      <label className="mail-check">
        <input
          type="checkbox"
          checked={prefs.previews}
          disabled={busy}
          onChange={(e) =>
            run(async () => {
              setNotificationPrefs({ previews: e.target.checked });
              if (mailOn) await keepPhoneMailFresh(mailStore);
            })
          }
        />
        Show the sender and subject
      </label>
      <label className="mail-check">
        <input
          type="checkbox"
          checked={prefs.messages}
          disabled={busy}
          onChange={(e) =>
            run(async () => {
              if (e.target.checked) {
                const allowed = await askNotificationPermission();
                if (allowed.permission !== "granted") throw new Error(BLOCKED);
              }
              setNotificationPrefs({ messages: e.target.checked });
            })
          }
        />
        New messages, while Desk is open
      </label>
      {status?.mail?.paused && (
        <p className="mail-connect-error">
          ZK Store stopped taking this phone's mail token (it ran out, or your
          vault key changed). Turn notifications off and on to renew it.
        </p>
      )}
      {status?.permission === "denied" && (
        <p className="mail-warn">{BLOCKED}</p>
      )}
      {error && <p className="mail-connect-error">{error}</p>}
      <p className="mail-dim">
        The phone checks for mail about every 15 minutes with a read-only token
        for your addresses
        {prefs.previews
          ? ", and opens the sender and subject itself with your addresses' keys, kept in the phone's keystore"
          : ""}
        . Notifications are made on the phone: no push service sees them.
      </p>
    </>
  );
}

/** A one-time offer to turn notifications on, in the Android app. */
function PhoneOffer() {
  const s = useMail();
  const [prefs, setPrefs] = useState(notificationPrefs);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (
    !phoneNotificationsAvailable() ||
    prefs.offered ||
    s.server !== "ready" ||
    !s.status?.addresses.some((a) => a.open)
  )
    return null;
  return (
    <div className="mail-offer" role="note">
      <BellRing size={16} />
      <span>{error ?? "Get notified on this phone about new mail?"}</span>
      <button
        className="mail-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await turnOnPhoneNotifications();
            setPrefs(notificationPrefs());
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Turn on
      </button>
      <button
        className="mail-link"
        onClick={() => setPrefs(setNotificationPrefs({ offered: true }))}
      >
        Not now
      </button>
    </div>
  );
}

function KeySection() {
  const s = useMail();
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const addresses = s.status?.addresses.map((a) => a.address).join(",");
  useEffect(() => {
    let cancelled = false;
    mailStore
      .pgpKey()
      .then((k) => !cancelled && setFingerprint(k?.getFingerprint() ?? null));
    return () => {
      cancelled = true;
    };
  }, [addresses]);
  const withKey = async (
    fn: (k: NonNullable<Awaited<ReturnType<typeof mailStore.pgpKey>>>) => void,
  ) => {
    const k = await mailStore.pgpKey();
    if (k) fn(k);
  };
  return (
    <>
      <h3>Encryption</h3>
      {!fingerprint ? (
        <p className="mail-dim">Open your vault to use your key.</p>
      ) : (
        <>
          <p className="mail-dim">
            Your Desk key is your OpenPGP key. Mail to anyone whose Desk key or
            OpenPGP key is in Contacts is encrypted. Share your public key below
            so people can write back encrypted.
          </p>
          <p className="mail-fingerprint">
            <KeyRound size={14} />
            <code>{groupFingerprint(fingerprint)}</code>
          </p>
          <div className="mail-key-actions">
            <button
              className="mail-btn is-small"
              onClick={() =>
                withKey((k) =>
                  download(
                    `Desk key ${fingerprint.slice(-8).toUpperCase()}.asc`,
                    new TextEncoder().encode(k.toPublic().armor()),
                    "application/pgp-keys",
                  ),
                )
              }
            >
              <Download size={14} /> Public key
            </button>
            <button
              className="mail-btn is-small"
              onClick={() =>
                withKey(async (k) => {
                  await navigator.clipboard.writeText(k.toPublic().armor());
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                })
              }
            >
              {copied ? "Copied" : "Copy public key"}
            </button>
            <button
              className="mail-link"
              onClick={() => setExporting((x) => !x)}
            >
              Use it in another mail app…
            </button>
          </div>
          {exporting && (
            <div className="mail-export">
              <p>
                The private key opens all your encrypted mail and signs as you,
                in Desk too. Only import it into a mail app you trust
                (Thunderbird, GnuPG), and don't keep the file around.
              </p>
              <button
                className="mail-btn is-small"
                onClick={() =>
                  withKey((k) => {
                    download(
                      `Desk private key ${fingerprint.slice(-8).toUpperCase()}.asc`,
                      new TextEncoder().encode(k.armor()),
                      "application/pgp-keys",
                    );
                    setExporting(false);
                  })
                }
              >
                <Download size={14} /> Download private key
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function SettingsDialog({
  onClose,
  onVault,
}: {
  onClose: () => void;
  onVault: () => void;
}) {
  const s = useMail();
  const [local, setLocal] = useState("");
  const [domain, setDomain] = useState("");
  const [releasing, setReleasing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await mailStore.refreshServer();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="mail-dialog-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="mail-settings" role="dialog" aria-label="Mail settings">
        <header className="mail-compose-head">
          <span>Mail settings</span>
          <button
            className="mail-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>
        <div className="mail-settings-body">
          {s.server === "none" && (
            <p>
              Your ZK Store server doesn't receive or send mail yet. Mail still
              shows any .eml file in your vault: what the Postbox Worker writes,
              or files you upload in Drawers or import here.
            </p>
          )}
          {s.server === "error" && (
            <p className="mail-connect-error">{s.error}</p>
          )}
          {s.server === "ready" && s.status && (
            <>
              <h3>Your addresses</h3>
              {s.status.addresses.length === 0 && (
                <p className="mail-dim">
                  No address yet. Claim one to receive and send mail from Desk.
                </p>
              )}
              <ul className="mail-addresses">
                {s.status.addresses.map((a) => (
                  <li key={a.address}>
                    <span>{a.address}</span>
                    <span
                      className="mail-dim"
                      title={`Mail to it is sealed to key ${a.fingerprint}`}
                    >
                      {a.open ? "receives and sends" : "key not in this vault"}
                    </span>
                    {releasing === a.address ? (
                      <span className="mail-release">
                        <span className="mail-dim">
                          Its mail on ZK Store goes, and anyone can claim it.
                        </span>
                        <button
                          className="mail-link mail-danger"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await mailStore.releaseAddress(a.address);
                              setReleasing(null);
                            })
                          }
                        >
                          Give it up
                        </button>
                        <button
                          className="mail-link"
                          onClick={() => setReleasing(null)}
                        >
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button
                        className="mail-link"
                        disabled={busy}
                        onClick={() => setReleasing(a.address)}
                      >
                        Give up
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {s.status.domains.length > 0 && (
                <form
                  className="mail-add-address"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (local.trim())
                      void run(async () => {
                        await mailStore.claimAddress(
                          `${local.trim()}@${domain || s.status!.domains[0]}`,
                        );
                        setLocal("");
                      });
                  }}
                >
                  <input
                    value={local}
                    onChange={(e) =>
                      setLocal(e.target.value.replace(/[@\s]/g, ""))
                    }
                    placeholder="name"
                    aria-label="New address"
                  />
                  {s.status.domains.length > 1 ? (
                    <select
                      value={domain || s.status.domains[0]}
                      onChange={(e) => setDomain(e.target.value)}
                      aria-label="Domain"
                    >
                      {s.status.domains.map((d) => (
                        <option key={d} value={d}>
                          @{d}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="mail-domain">@{s.status.domains[0]}</span>
                  )}
                  <button className="mail-btn" disabled={busy || !local.trim()}>
                    Claim
                  </button>
                </form>
              )}
              <p className="mail-dim">
                Mail to these addresses is sealed as it arrives on ZK Store, to
                keys only your vault opens. Sending goes through ZK Store, in
                the clear on the way like all email unless you encrypt it.
              </p>
            </>
          )}
          {phoneNotificationsAvailable() && s.server === "ready" && (
            <PhoneSection />
          )}
          <KeySection />
          {error && <p className="mail-connect-error">{error}</p>}
          <button className="mail-link" onClick={onVault}>
            <ShieldCheck size={12} /> Vault
          </button>
        </div>
      </div>
    </div>
  );
}

export function MailApp() {
  const s = useMail();
  const zk = useZkState();
  const sync = useSyncExternalStore(
    (cb) => mailStore.sync.subscribe(cb),
    () => mailStore.sync.getState(),
  );
  const unlocked = zk.status === "unlocked";
  const { resolvedTheme } = useTheme();
  const [folder, setFolder] = useState<Folder>("inbox");
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [compose, setCompose] = useState<ComposeDraft | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [settings, setSettings] = useState(false);
  const vaultOpen = useVaultDialogOpen();
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void reconnect();
  }, []);
  useContactsFromVault();
  const people = usePeople();

  // Another app asked for a new message: /mail#compose?to=…&subject=…&body=…
  useEffect(() => {
    if (!unlocked || !location.hash.startsWith("#compose")) return;
    const q = new URLSearchParams(location.hash.replace(/^#compose\??/, ""));
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    setCompose({
      to: q.get("to") ?? "",
      cc: "",
      bcc: "",
      subject: q.get("subject") ?? "",
      text: q.get("body") ?? "",
    });
  }, [unlocked]);

  useEffect(() => {
    if (!unlocked) return;
    mailStore.load().catch((e) => {
      console.error("Couldn't open your mail:", e);
      setToast("Couldn't open your mail from the vault.");
    });
  }, [unlocked, zk.vaultId]);

  // On the Android app: ring for new mail while Mail isn't on screen, and
  // keep the phone's background check's token and addresses current
  useEffect(() => followMail(mailStore), []);
  useEffect(() => {
    if (!unlocked || s.server !== "ready") return;
    keepPhoneMailFresh(mailStore).catch((e) =>
      console.warn("Couldn't renew mail notifications:", e),
    );
  }, [unlocked, s.server, s.status]);

  // Look for new mail now and then, and when the tab comes back
  useEffect(() => {
    if (!unlocked) return;
    const check = () => {
      mailOnScreen(mailStore);
      if (document.visibilityState === "visible") void mailStore.checkMail();
    };
    const t = setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
    };
  }, [unlocked]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const list = useMemo(
    () => listMessages(s.box, folder, query),
    [s.box, folder, query],
  );
  const current = selected ? s.box.messages[selected] : undefined;
  const open = current && !current.deleted ? current : null;

  const sendAs = mailStore.sendAs();
  const checkKeys = useCallback(async (addresses: string[]) => {
    if (!(await mailStore.pgpKey())) return null;
    return mailStore.missingKeys(addresses);
  }, []);
  const sendingNote =
    s.server !== "ready"
      ? "Sending needs mail set up on your ZK Store server."
      : !s.status?.sending
        ? "Sending isn't set up on your ZK Store server yet."
        : sendAs.length === 0
          ? "Claim an address in Mail settings to send from."
          : null;

  const checkNow = useCallback(async () => {
    try {
      const n = await mailStore.checkMail();
      setToast(n ? `${n} new message${n === 1 ? "" : "s"}` : "No new mail");
    } catch {
      setToast("Couldn't check for mail.");
    }
  }, []);

  const importFiles = async (files: File[]) => {
    const emls = files.filter(
      (f) => /\.eml$/i.test(f.name) || f.type === "message/rfc822",
    );
    if (!emls.length) {
      setToast("Choose .eml files to import.");
      return;
    }
    try {
      const n = await mailStore.importFiles(emls);
      setToast(`Imported ${n} message${n === 1 ? "" : "s"}`);
      setFolder("inbox");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Couldn't import those files.");
    }
  };

  // Keyboard: C compose, / search, Esc closes the message
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !unlocked ||
        compose ||
        settings ||
        vaultOpen ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      )
        return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "c") setCompose(draftFor("new"));
      else if (e.key === "/") document.getElementById("mail-search")?.focus();
      else if (e.key === "Escape") setSelected(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const footerRight = (
    <div className="mail-status-right">
      <InstallButton appId="mail" />
      <ProductSwitcher currentProduct="mail" />
    </div>
  );

  if (!unlocked)
    return (
      <>
        <div className="mail-app">
          <header className="mail-header">
            <h1 className="mail-brand">
              <Mail size={20} /> <span>Mail</span>
            </h1>
            <div className="mail-spacer" />
            <ThemeButton />
          </header>
          <VaultConnectScreen
            appName="Mail"
            icon={<Mail size={32} />}
            appId="mail"
            description="Your mail is kept end-to-end encrypted in your ZK Store vault and is only ever opened on your devices. Search and the spam filter run here too."
            points={[
              "New mail is sealed to a key only your vault holds",
              "Every message is a standard .eml file you can download",
            ]}
          />
          <footer className="mail-status-bar">
            <span>Needs your vault</span>
            {footerRight}
          </footer>
        </div>
      </>
    );

  const sidebar = (
    <Sidebar
      folder={folder}
      onFolder={(f) => {
        setFolder(f);
        setSelected(null);
        setDrawer(false);
      }}
      onCompose={() => {
        setDrawer(false);
        setCompose(draftFor("new"));
      }}
      onSettings={() => {
        setDrawer(false);
        setSettings(true);
      }}
    />
  );

  return (
    <>
      <div
        className={`mail-app${dragging ? " is-dragging" : ""}`}
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length)
            void importFiles([...e.dataTransfer.files]);
        }}
      >
        <header className="mail-header">
          <button
            className="mail-icon-btn mail-menu"
            onClick={() => setDrawer(true)}
            aria-label="Folders"
          >
            <Menu size={20} />
          </button>
          <h1 className="mail-brand">
            <Mail size={20} /> <span>Mail</span>
          </h1>
          <input
            id="mail-search"
            className="mail-search"
            type="search"
            placeholder="Search mail"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
            }}
            aria-label="Search mail"
          />
          <div className="mail-actions">
            <button
              className="mail-icon-btn"
              onClick={() => void checkNow()}
              title="Check for new mail"
              aria-label="Check for new mail"
            >
              <RefreshCw size={18} className={s.fetching ? "mail-spin" : ""} />
            </button>
            <button
              className="mail-icon-btn"
              onClick={() => fileRef.current?.click()}
              title="Import .eml files"
              aria-label="Import .eml files"
            >
              <Upload size={18} />
            </button>
            <button
              className="mail-icon-btn"
              onClick={() => setSettings(true)}
              title="Mail settings"
              aria-label="Mail settings"
            >
              <SlidersHorizontal size={18} />
            </button>
            <VaultButton appName="Mail" iconOnly />
            <ThemeButton />
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".eml,message/rfc822"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void importFiles([...e.target.files]);
              e.target.value = "";
            }}
          />
        </header>

        <div className={`mail-body${open ? " has-open" : ""}`}>
          <div className="mail-side-col">{sidebar}</div>
          {drawer && (
            <div className="mail-drawer">
              <button
                className="mail-drawer-scrim"
                aria-label="Close folders"
                onClick={() => setDrawer(false)}
              />
              <div className="mail-drawer-panel">{sidebar}</div>
            </div>
          )}
          <section className="mail-list" aria-label="Messages">
            <PhoneOffer />
            <div className="mail-list-head">
              {query.trim()
                ? `Results for “${query.trim()}”`
                : FOLDER_ITEMS.find((f) => f.id === folder)!.label}
            </div>
            <div className="mail-list-scroll">
              {s.loading && !list.length && (
                <p className="mail-empty">Opening your mail…</p>
              )}
              {!s.loading && !list.length && (
                <p className="mail-empty">
                  {query.trim()
                    ? "Nothing matches."
                    : folder === "inbox"
                      ? s.server === "none"
                        ? "No mail yet. Drop .eml files here to import them."
                        : "No mail yet."
                      : "Nothing here."}
                </p>
              )}
              {list.map((m) => (
                <MessageRow
                  key={m.id}
                  m={m}
                  active={m.id === selected}
                  people={people}
                  onOpen={() => setSelected(m.id)}
                />
              ))}
            </div>
          </section>
          <div className="mail-reader-col">
            {open ? (
              <Reader
                m={open}
                dark={resolvedTheme === "dark"}
                onBack={() => setSelected(null)}
                onOpen={setSelected}
                onCompose={setCompose}
                onToast={setToast}
              />
            ) : (
              <p className="mail-empty">Select a message.</p>
            )}
          </div>
        </div>

        <button
          className="mail-fab"
          onClick={() => setCompose(draftFor("new"))}
          aria-label="Compose"
          title="Compose"
        >
          <PenSquare size={24} />
        </button>

        {dragging && (
          <div className="mail-drop" aria-hidden>
            <Upload size={32} /> Drop .eml files to import them
          </div>
        )}
        {toast && (
          <div className="mail-toast" role="status">
            {toast}
          </div>
        )}

        <footer className="mail-status-bar">
          <span
            className={
              s.error || sync.status === "pending" || sync.status === "error"
                ? "mail-warn"
                : ""
            }
          >
            {s.error ??
              (sync.status === "pending" || sync.status === "error"
                ? (sync.message ?? "Waiting to save to your vault")
                : sync.status === "saving"
                  ? "Saving to your vault…"
                  : s.fetching
                    ? "Checking for mail…"
                    : s.lastFetchAt
                      ? `Saved in your vault · checked ${formatWhen(s.lastFetchAt)}`
                      : s.server === "none"
                        ? "Showing mail from your vault"
                        : "End-to-end encrypted in your vault")}
          </span>
          {footerRight}
        </footer>
      </div>
      {compose && (
        <ComposeDialog
          draft={compose}
          fromOptions={sendAs}
          sendingNote={sendingNote}
          onSend={(mail, replyTo, options) =>
            mailStore.send(mail, replyTo, options)
          }
          checkKeys={checkKeys}
          onClose={() => setCompose(null)}
        />
      )}
      {settings && (
        <SettingsDialog
          onClose={() => setSettings(false)}
          onVault={() => {
            setSettings(false);
            openVault("Mail");
          }}
        />
      )}
    </>
  );
}
