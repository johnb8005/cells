import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Mail,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  QrCode,
  ScanLine,
  Send,
  ShieldCheck,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { onScreen } from "@desk/platform/appNotifications";
import {
  isMuted,
  notificationsOn,
  notifySupport,
  previewsOn,
  setMuted,
  setPreviews,
  shellWatches,
  turnOffNotifications,
  turnOnNotifications,
  watchMessages,
} from "./notifications";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { ShareDialog, ShareLinkDialog } from "@desk/zk/ui/ShareDialog";
import {
  VaultButton,
  VaultConnectScreen,
  useZkState,
} from "@desk/zk/ui/VaultConnect";
import { zkSession } from "@desk/zk/zkSession";
import { displayName, type Contact } from "@desk/people/contact";
import { contactForKey } from "@desk/people/directory";
import { deskContactKey, isDeskKey } from "@desk/people/identity";
import {
  AddToContactsButton,
  ContactPicker,
  PersonAvatar,
  useContacts,
  useContactsFromVault,
} from "@desk/people/ui/People";
import {
  MAX_MESSAGE_LENGTH,
  formatDay,
  formatListTime,
  lastMessage,
  receiptsFor,
  unreadCount,
  type ChatMessage,
  type Delivery,
} from "./chat";
import {
  MESSAGES_LIBRARY,
  messagesAppUrl,
  messagesStore,
  type Conversation,
} from "./messagesStore";
import { Modal } from "./Modal";
import { HelloLinkDialog, PROFILE_HASH, ProfileDialog } from "./Profile";
import { QrScanner, SCAN_HASH } from "./QrScanner";
import "./MessagesApp.css";

// The open conversation comes from the address: /messages/<file id>
function openIdFromPath(): string | null {
  const path = window.location.pathname.slice(BASE_PATH.length);
  const match = path.match(/^\/messages\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]!) : null;
}

function go(id: string | null, replace = false) {
  const url = `${BASE_PATH}/messages${id ? `/${encodeURIComponent(id)}` : ""}`;
  if (replace) window.history.replaceState({}, "", url);
  else window.history.pushState({}, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function useOpenId(): string | null {
  return useSyncExternalStore((onChange) => {
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, openIdFromPath);
}

function useMessages() {
  return useSyncExternalStore(messagesStore.subscribe, messagesStore.getState);
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="msg-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

// ---- Who's who ----

/** Someone in a conversation, as this vault knows them. */
interface Person {
  /** Their id in the conversation. */
  by: string;
  /** The contact's name when they're in Contacts, else the name they gave. */
  name: string;
  /** In Contacts, matched by a Desk key their messages are signed with. */
  contact: Contact | null;
  /** Their Desk key, from a message whose signature checks out. */
  key: string | null;
}

/**
 * Who wrote what. A message is matched to a contact only by its sender's Desk
 * key, and only when its signature checks out; the name a sender types is
 * never enough.
 */
function usePeople(c: Conversation): (by: string, typed?: string) => Person {
  const contacts = useContacts();
  return useMemo(() => {
    const keys = new Map<string, string>();
    const names = new Map<string, string>();
    for (const m of c.chat.messages) {
      names.set(m.by, m.name);
      if (m.key && c.verified[m.id]) keys.set(m.by, m.key);
    }
    for (const markers of [c.chat.read, c.chat.got ?? {}])
      for (const [by, r] of Object.entries(markers))
        if (!names.has(by) && r.name) names.set(by, r.name);
    const cache = new Map<string, Person>();
    return (by: string, typed?: string) => {
      const hit = cache.get(by);
      if (hit && !typed) return hit;
      const key = keys.get(by) ?? null;
      const contact = key ? (contactForKey(key)?.contact ?? null) : null;
      const person: Person = {
        by,
        name: contact
          ? displayName(contact)
          : (typed ?? names.get(by) ?? "Someone"),
        contact,
        key,
      };
      if (!typed) cache.set(by, person);
      return person;
    };
    // contacts: names change when the address book does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.chat, c.verified, contacts]);
}

/** Everyone in the conversation but you, by their id. */
function othersIn(c: Conversation): string[] {
  const ids = new Set<string>();
  for (const m of c.chat.messages) if (m.by !== c.me) ids.add(m.by);
  for (const markers of [c.chat.read, c.chat.got ?? {}])
    for (const [by, r] of Object.entries(markers))
      if (by !== c.me && r.name) ids.add(by);
  return [...ids];
}

/** Where one of your messages is: a clock, one tick, two, two blue ones. */
function deliveryOf(c: Conversation, m: ChatMessage): Delivery {
  return c.pending[m.id] ? "pending" : receiptsFor(c.chat, c.me, m).status;
}

const DELIVERY_LABEL: Record<Delivery, string> = {
  pending: "Sending…",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
};

function Ticks({ status }: { status: Delivery }) {
  const label = DELIVERY_LABEL[status];
  return (
    <span
      className={`msg-ticks is-${status}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {status === "pending" ? (
        <Clock size={12} strokeWidth={2.5} />
      ) : status === "sent" ? (
        <Check size={15} strokeWidth={2.5} />
      ) : (
        <CheckCheck size={15} strokeWidth={2.5} />
      )}
    </span>
  );
}

/** Follows the muted conversations on this device. */
function useMuted(docId: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("desk-messages-muted", onChange);
      window.addEventListener("storage", onChange);
      return () => {
        window.removeEventListener("desk-messages-muted", onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    () => isMuted(docId),
  );
}

/**
 * What to call a conversation: a one-to-one one from a profile code goes by
 * the other person's name, the rest by their own.
 */
function titleOf(c: Conversation, person: (by: string) => Person): string {
  if (!c.chat.direct) return c.title;
  const other = othersIn(c)[0];
  if (other) return person(other).name;
  return c.me === "owner"
    ? "Waiting for them to say hi"
    : (c.startedBy ?? c.title);
}

/** Your profile code's conversation, before anyone has used it. */
const isUnusedCode = (c: Conversation) =>
  !!c.chat.direct && c.me === "owner" && c.chat.messages.length === 0;

function Avatar({
  name,
  contact,
  size = 40,
}: {
  name: string;
  contact?: Contact | null;
  size?: number;
}) {
  return (
    <PersonAvatar
      className="msg-avatar"
      contact={contact}
      name={name}
      size={size}
    />
  );
}

// ---- Conversation list ----

function ConversationRow({ c }: { c: Conversation }) {
  const person = usePeople(c);
  const unread = unreadCount(c.chat, c.me);
  const last = lastMessage(c.chat);
  const others = othersIn(c).map((by) => person(by));
  // Just one other person: their picture
  const face = others.length === 1 ? others[0]! : null;
  const title = titleOf(c, person);
  const muted = useMuted(c.docId);
  const mineLast = !!last && last.by === c.me;
  const preview = !last
    ? c.startedBy
      ? `Started by ${c.startedBy}`
      : "No messages yet"
    : `${mineLast ? "" : `${person(last.by).name}: `}${last.text.replace(/\s+/g, " ")}`;
  return (
    <li>
      <button
        className={`msg-item${unread ? " is-unread" : ""}`}
        onClick={() => go(c.fileId)}
      >
        <Avatar
          name={face?.contact || c.chat.direct ? title : c.title}
          contact={face?.contact}
        />
        <span className="msg-item-text">
          <span className="msg-item-top">
            <span className="msg-item-title">{title}</span>
            {last && (
              <time
                className="msg-item-time"
                dateTime={new Date(last.at).toISOString()}
              >
                {formatListTime(last.at)}
              </time>
            )}
          </span>
          <span className="msg-item-bottom">
            {mineLast && last && <Ticks status={deliveryOf(c, last)} />}
            <span className="msg-item-preview">{preview}</span>
            {muted && (
              <span className="msg-muted" title="Muted on this device">
                <BellOff size={14} aria-label="Muted" />
              </span>
            )}
            {unread > 0 && (
              <span
                className={`msg-badge${muted ? " is-muted" : ""}`}
                aria-label={`${unread} unread`}
              >
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

function ConversationList({
  conversations,
  loading,
  error,
  onNew,
}: {
  conversations: Conversation[];
  loading: boolean;
  error: string | null;
  onNew: () => void;
}) {
  conversations = conversations.filter((c) => !isUnusedCode(c));
  return (
    <main className="msg-main">
      {error && (
        <p className="msg-error" role="alert">
          {error}
        </p>
      )}
      {loading && conversations.length === 0 ? (
        <div className="msg-empty">
          <span className="msg-spinner" /> Loading conversations…
        </div>
      ) : conversations.length === 0 ? (
        <div className="msg-empty">
          <MessageCircle size={40} />
          <p>No conversations yet</p>
          <span>
            Start one with +, then send its invite link to the people you want
            in it. Or show someone your profile code (the QR button at the top)
            so they can scan it and chat with you.
          </span>
        </div>
      ) : (
        <ul className="msg-list">
          {conversations.map((c) => (
            <ConversationRow key={c.fileId} c={c} />
          ))}
        </ul>
      )}
      <button
        className="msg-fab"
        onClick={onNew}
        title="New conversation"
        aria-label="New conversation"
      >
        <Plus size={26} />
      </button>
    </main>
  );
}

// ---- Dialogs ----

/** Someone picked to invite, from Contacts. */
interface Invitee {
  name: string;
  email: string | null;
  /** They have a Desk key, so they're recognised once they write. */
  hasKey: boolean;
}

const hasDeskKey = (c: Contact) => c.keys.some((k) => isDeskKey(k));

function NewConversationDialog({
  myName,
  onClose,
  onCreated,
}: {
  myName: string;
  onClose: () => void;
  onCreated: (fileId: string, link: string | null, invitees: Invitee[]) => void;
}) {
  const contacts = useContacts();
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [name, setName] = useState(myName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = picked
    .map((id) => contacts.find((c) => c.id === id))
    .filter((c): c is Contact => !!c);
  // Named after the people in it until you name it yourself
  const autoTitle = people.map((c) => displayName(c)).join(", ");
  const finalTitle = titleTouched ? title : title || autoTitle;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finalTitle.trim() || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { fileId, link } = await messagesStore.create(finalTitle, name);
      onCreated(
        fileId,
        link,
        people.map((c) => ({
          name: displayName(c),
          email: c.emails[0]?.value ?? null,
          hasKey: hasDeskKey(c),
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="New conversation" onClose={onClose}>
      <form className="msg-form" onSubmit={create}>
        <span className="msg-label">With</span>
        <ContactPicker
          selected={picked}
          autoFocus
          onToggle={(c) =>
            setPicked((list) =>
              list.includes(c.id)
                ? list.filter((id) => id !== c.id)
                : [...list, c.id],
            )
          }
          badge={(c) => (hasDeskKey(c) ? "Desk key" : null)}
        />
        <label htmlFor="msg-new-title">Name</label>
        <input
          id="msg-new-title"
          className="msg-input"
          value={titleTouched ? title : title || autoTitle}
          onChange={(e) => {
            setTitle(e.target.value);
            setTitleTouched(true);
          }}
          placeholder="Sam and me, Weekend plans…"
          maxLength={80}
        />
        <label htmlFor="msg-new-me">Your name, as the others will see it</label>
        <input
          id="msg-new-me"
          className="msg-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
        />
        <p className="msg-hint">
          You'll get an invite link to send to them. Anyone with the link can
          join after signing in to their own vault. People with a Desk key in
          your contacts show with their contact name once they write, so you
          know it's them.
        </p>
        {error && (
          <p className="msg-error" role="alert">
            {error}
          </p>
        )}
        <div className="msg-actions">
          <button type="button" className="msg-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="msg-btn msg-btn-primary"
            disabled={busy || !finalTitle.trim() || !name.trim()}
          >
            {busy ? "Starting…" : "Start"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Desk Mail, with a new message filled in. */
function deskMailUrl(to: string, subject: string, body: string): string {
  const q = new URLSearchParams({ to, subject, body });
  return `${BASE_PATH}/mail#compose?${q.toString()}`;
}

function inviteText(link: string, title: string) {
  return {
    subject: `Join "${title}" on Desk Messages`,
    body: `I started a conversation on Desk Messages. It's end-to-end encrypted: open this link and sign in to your vault to join.\n\n${link}\n`,
  };
}

function InviteDialog({
  link,
  title,
  invitees = [],
  onClose,
}: {
  link: string;
  title: string;
  invitees?: Invitee[];
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused: the link stays selectable
    }
  };
  const { subject, body } = inviteText(link, title);
  const emails = invitees
    .map((p) => p.email)
    .filter((e): e is string => !!e)
    .join(", ");
  return (
    <Modal title="Invite people" onClose={onClose}>
      <div className="msg-form">
        <p className="msg-hint">
          Send this link to the people you want in the conversation. The key is
          after the #, so it never reaches the server.
        </p>
        <div className="msg-link-row">
          <input
            className="msg-input"
            value={link}
            readOnly
            aria-label="Invite link"
            onFocus={(e) => e.currentTarget.select()}
          />
          <button className="msg-btn msg-btn-primary" onClick={copy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {invitees.length > 0 && (
          <div className="msg-invitees">
            <span className="msg-label">Invite</span>
            <ul>
              {invitees.map((p) => (
                <li key={`${p.name}-${p.email}`}>
                  <Avatar name={p.name} size={26} />
                  <span className="msg-invitee-name">
                    {p.name}
                    <span className="msg-hint">
                      {p.email ?? "No email address in Contacts"}
                      {p.hasKey ? " · Desk key" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {emails && (
              <div className="msg-actions msg-actions-start">
                <a
                  className="msg-btn msg-btn-primary"
                  href={deskMailUrl(emails, subject, body)}
                >
                  <Mail size={16} /> Email with Desk Mail
                </a>
                <a
                  className="msg-btn"
                  href={`mailto:${encodeURIComponent(emails).replace(/%2C/g, ",").replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                >
                  Other mail app
                </a>
              </div>
            )}
          </div>
        )}
        <div className="msg-actions">
          <button className="msg-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---- One conversation ----

function liveLabel(c: Conversation): string {
  switch (c.live) {
    case "live":
      return "";
    case "connecting":
    case null:
      return "Connecting…";
    case "offline":
      return "Reconnecting…";
    case "revoked":
      return "You're no longer in this conversation";
    default:
      return "Not connected";
  }
}

const timeOf = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/** Desk's window has the keyboard (a tab's frame counts as the window). */
function windowFocused(): boolean {
  try {
    return (window.top ?? window).document.hasFocus();
  } catch {
    return document.hasFocus();
  }
}

/** Under one of your messages: who read it, who has it, who doesn't yet. */
function ReceiptInfo({
  c,
  m,
  name,
}: {
  c: Conversation;
  m: ChatMessage;
  name: (by: string, fallback?: string) => string;
}) {
  if (c.pending[m.id])
    return (
      <div className="msg-receipts">
        Not sent yet: it goes out as soon as Desk reconnects.
      </div>
    );
  const r = receiptsFor(c.chat, c.me, m);
  const names = (list: { by: string; name: string }[]) =>
    list.map((x) => name(x.by, x.name)).join(", ");
  const got = new Set([...r.read, ...r.delivered].map((x) => x.by));
  const waiting = r.others.filter((by) => !got.has(by));
  return (
    <div className="msg-receipts">
      {r.others.length === 0 && "Sent. Nobody else is here yet."}
      {r.read.length > 0 && (
        <span>
          <CheckCheck size={13} className="is-read" /> Read by {names(r.read)}
        </span>
      )}
      {r.delivered.length > 0 && (
        <span>
          <CheckCheck size={13} /> Delivered to {names(r.delivered)}
        </span>
      )}
      {waiting.length > 0 && (
        <span>
          <Check size={13} /> Not received yet by{" "}
          {waiting.map((by) => name(by)).join(", ")}
        </span>
      )}
    </div>
  );
}

function ChatView({
  c,
  myKey,
  initialInvite,
  onInviteShown,
}: {
  c: Conversation;
  myKey: string | null;
  initialInvite: { link: string; invitees: Invitee[] } | null;
  onInviteShown: () => void;
}) {
  const [text, setText] = useState("");
  const [invite, setInvite] = useState<{
    link: string;
    invitees: Invitee[];
  } | null>(initialInvite);
  const [manage, setManage] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  /** Your message whose "Read by / Delivered to" shows. */
  const [info, setInfo] = useState<string | null>(null);
  const muted = useMuted(c.docId);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const owner = c.me === "owner";
  const person = usePeople(c);
  const otherIds = othersIn(c);
  const others = otherIds.map((by) => person(by).name);
  const face = otherIds.length === 1 ? person(otherIds[0]!) : null;
  // "Seen by" under your newest message, in a group (ticks say it for two)
  const last = lastMessage(c.chat);
  const seen =
    last && last.by === c.me && otherIds.length > 1
      ? Object.entries(c.chat.read)
          .filter(([by, r]) => by !== c.me && r.at >= last.at)
          .map(([by, r]) => person(by, r.name || undefined).name)
      : [];
  const typing = Object.entries(c.typing)
    .filter(([by]) => by !== c.me)
    .map(([by, name]) => person(by, name).name);
  // Yours: sent as you, and not signed with somebody else's key
  const isMine = (m: ChatMessage) =>
    m.by === c.me && !(m.key && myKey && m.key !== myKey);
  const status = liveLabel(c);

  useEffect(() => {
    if (initialInvite) onInviteShown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(null), 3000);
    return () => clearTimeout(t);
  }, [added]);

  // Keep the newest message in view
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [c.chat.messages.length, typing.length]);

  // Read only while you can see it: Desk in front, this tab the one shown
  // (a Messages tab left open behind another one doesn't count)
  useEffect(() => {
    const mark = () => {
      if (onScreen() && windowFocused()) messagesStore.markRead(c.fileId);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    window.addEventListener("focus", mark);
    window.top?.addEventListener("focus", mark);
    // Switching to this tab in the shell fires nothing here
    const timer = setInterval(mark, 1500);
    return () => {
      document.removeEventListener("visibilitychange", mark);
      window.removeEventListener("focus", mark);
      window.top?.removeEventListener("focus", mark);
      clearInterval(timer);
    };
  }, [c.fileId, c.chat.messages.length]);

  const send = () => {
    if (!text.trim()) return;
    void messagesStore.send(c.fileId, text);
    setText("");
    lastTyping.current = 0;
    inputRef.current?.focus();
  };

  const onChange = (value: string) => {
    setText(value);
    const now = Date.now();
    if (value.trim() && now - lastTyping.current > 2000) {
      lastTyping.current = now;
      messagesStore.typing(c.fileId, true);
    } else if (!value.trim() && lastTyping.current) {
      lastTyping.current = 0;
      messagesStore.typing(c.fileId, false);
    }
  };

  const showInvite = async () => {
    const link = await messagesStore.inviteLink(c.fileId).catch(() => null);
    if (link) setInvite({ link, invitees: [] });
    else setManage(true);
  };

  const leave = async () => {
    const question = owner
      ? `Delete "${c.title}"? It ends for everyone in it.`
      : `Leave "${c.title}"? You can only come back with a new invite link.`;
    if (!window.confirm(question)) return;
    await messagesStore.leave(c.fileId).catch((e) => alert(String(e)));
    go(null, true);
  };

  const back = () => {
    if (window.history.length > 1 && window.history.state)
      window.history.back();
    else go(null, true);
  };

  // Day headings, and the name above a run of someone else's messages
  const rows: React.ReactNode[] = [];
  let day = "";
  let previous: ChatMessage | null = null;
  for (const m of c.chat.messages) {
    const d = formatDay(m.at);
    if (d !== day) {
      day = d;
      previous = null;
      rows.push(
        <div className="msg-day" key={`day-${m.id}`}>
          {d}
        </div>,
      );
    }
    const mine = isMine(m);
    const first = !previous || previous.by !== m.by;
    const who = mine ? null : person(m.by);
    const verified = !!(who?.contact && m.key && c.verified[m.id]);
    rows.push(
      <div
        key={m.id}
        className={`msg-row${mine ? " is-mine" : ""}${first ? " is-first" : ""}`}
      >
        {who && first && (
          <span className="msg-author">
            <Avatar name={who.name} contact={who.contact} size={20} />
            {who.contact ? who.name : m.name}
            {verified && (
              <span
                className="people-verified"
                title="Signed with the Desk key in your contacts"
                aria-label="Verified"
              >
                <BadgeCheck size={14} />
              </span>
            )}
            {who.key && !who.contact && (
              <AddToContactsButton
                key={who.key}
                name={m.name}
                contactKey={deskContactKey(who.key)}
                onAdded={(contact) =>
                  setAdded(`Added ${displayName(contact)} to Contacts`)
                }
              />
            )}
          </span>
        )}
        <div className="msg-bubble">
          <span className="msg-text">{m.text}</span>
          {mine ? (
            <button
              type="button"
              className="msg-meta"
              onClick={() => setInfo(info === m.id ? null : m.id)}
              aria-expanded={info === m.id}
              title="Who has it"
            >
              <time dateTime={new Date(m.at).toISOString()}>
                {timeOf(m.at)}
              </time>
              <Ticks status={deliveryOf(c, m)} />
            </button>
          ) : (
            <time className="msg-meta" dateTime={new Date(m.at).toISOString()}>
              {timeOf(m.at)}
            </time>
          )}
        </div>
        {mine && info === m.id && (
          <ReceiptInfo c={c} m={m} name={(by, n) => person(by, n).name} />
        )}
      </div>,
    );
    previous = m;
  }

  return (
    <>
      <header className="msg-header msg-chat-header">
        <button
          className="msg-icon-btn"
          onClick={back}
          title="Back to conversations"
          aria-label="Back to conversations"
        >
          <ArrowLeft size={20} />
        </button>
        <Avatar
          name={face?.contact || c.chat.direct ? titleOf(c, person) : c.title}
          contact={face?.contact}
          size={34}
        />
        <div className="msg-chat-title">
          <h1>{titleOf(c, person)}</h1>
          <span className="msg-chat-sub">
            {status ||
              (others.length
                ? `You, ${others.join(", ")}`
                : owner
                  ? "Only you so far: invite someone"
                  : `Started by ${c.startedBy ?? "someone"}`)}
          </span>
        </div>
        {owner && !c.chat.direct && (
          <button
            className="msg-icon-btn"
            onClick={() => void showInvite()}
            title="Invite people"
            aria-label="Invite people"
          >
            <UserPlus size={18} />
          </button>
        )}
        <button
          className="msg-icon-btn"
          onClick={() => setMuted(c.docId, !muted)}
          title={
            muted
              ? "Muted on this device: turn notifications back on"
              : "Mute notifications for this conversation"
          }
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
        >
          {muted ? <BellOff size={18} /> : <Bell size={18} />}
        </button>
        <button
          className="msg-icon-btn"
          onClick={() => void leave()}
          title={owner ? "Delete conversation" : "Leave conversation"}
          aria-label={owner ? "Delete conversation" : "Leave conversation"}
        >
          <LogOut size={18} />
        </button>
      </header>
      <div className="msg-thread" ref={listRef}>
        {c.chat.messages.length === 0 && (
          <div className="msg-thread-empty">
            <ShieldCheck size={20} />
            Messages here are end-to-end encrypted. Only the people in this
            conversation can read them.
          </div>
        )}
        {rows}
        {seen.length > 0 && (
          <div className="msg-seen">Seen by {seen.join(", ")}</div>
        )}
        {typing.length > 0 && (
          <div className="msg-typing">
            {typing.join(", ")} {typing.length === 1 ? "is" : "are"} typing…
          </div>
        )}
      </div>
      {c.error && (
        <p className="msg-error msg-chat-error" role="alert">
          {c.error}
        </p>
      )}
      {added && (
        <p className="msg-toast" role="status">
          {added}
        </p>
      )}
      {c.readOnly ? (
        <div className="msg-readonly">You can read this conversation only.</div>
      ) : (
        <form
          className="msg-composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={inputRef}
            className="msg-composer-input"
            value={text}
            rows={1}
            maxLength={MAX_MESSAGE_LENGTH}
            placeholder="Message"
            aria-label="Message"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button
            type="submit"
            className="msg-send"
            disabled={!text.trim()}
            title="Send"
            aria-label="Send"
          >
            <Send size={18} />
          </button>
        </form>
      )}
      {invite && (
        <InviteDialog
          link={invite.link}
          title={c.title}
          invitees={invite.invitees}
          onClose={() => setInvite(null)}
        />
      )}
      {manage && (
        <ShareDialog
          doc={{
            id: c.fileId,
            docId: c.docId,
            name: c.fileName,
            size: 0,
            updatedAt: 0,
          }}
          library={MESSAGES_LIBRARY}
          appUrl={messagesAppUrl()}
          onClose={() => setManage(false)}
          onChange={() => void messagesStore.reload()}
        />
      )}
    </>
  );
}

// ---- Notifications ----

const OFFERED_KEY = "desk.messages.notifyOffered";

/** Whether notifications are on here; follows changes made in any tab. */
function useNotificationsOn(): boolean {
  const [on, setOn] = useState(notificationsOn);
  useEffect(() => {
    const check = () => setOn(notificationsOn());
    window.addEventListener("storage", check);
    window.addEventListener("focus", check);
    window.addEventListener("desk-messages-notify", check);
    return () => {
      window.removeEventListener("storage", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("desk-messages-notify", check);
    };
  }, []);
  return on;
}

const notifyChanged = () =>
  window.dispatchEvent(new Event("desk-messages-notify"));

function NotificationsDialog({ onClose }: { onClose: () => void }) {
  const on = useNotificationsOn();
  const [previews, setPreviewsState] = useState(previewsOn);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const support = notifySupport();
  const toggle = async (want: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (want) await turnOnNotifications();
      else turnOffNotifications();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      notifyChanged();
    }
  };
  return (
    <Modal title="Notifications" onClose={onClose}>
      <div className="msg-form">
        <label className="msg-check">
          <input
            type="checkbox"
            checked={on}
            disabled={busy}
            onChange={(e) => void toggle(e.target.checked)}
          />
          <span>
            New messages on this {support === "android" ? "phone" : "device"}
            <span className="msg-hint">
              One notification per conversation, gone once you've read it.
              Nothing rings for the conversation you're looking at.
            </span>
          </span>
        </label>
        <label className="msg-check">
          <input
            type="checkbox"
            checked={previews}
            disabled={busy}
            onChange={(e) => {
              setPreviews(e.target.checked);
              setPreviewsState(e.target.checked);
            }}
          />
          <span>
            Show who wrote and what they said
            <span className="msg-hint">
              Off, a notification only says "New message".
            </span>
          </span>
        </label>
        {error && (
          <p className="msg-error" role="alert">
            {error}
          </p>
        )}
        <p className="msg-hint">
          Notifications are made here, from the message Desk decrypted: no push
          service sees them. They come while Desk is open, in front or in the
          background, not once it's closed. Mute one conversation with the bell
          at its top.
        </p>
        <div className="msg-actions">
          <button className="msg-btn msg-btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** A one-time offer above the list to turn notifications on. */
function NotificationOffer() {
  const on = useNotificationsOn();
  const [offered, setOffered] = useState(() => {
    try {
      return !!localStorage.getItem(OFFERED_KEY);
    } catch {
      return true;
    }
  });
  const [error, setError] = useState<string | null>(null);
  if (on || offered || notifySupport() === "none") return null;
  const answer = () => {
    try {
      localStorage.setItem(OFFERED_KEY, "1");
    } catch {
      /* blocked storage */
    }
    setOffered(true);
  };
  return (
    <div className="msg-offer" role="note">
      <BellRing size={16} />
      <span>{error ?? "Get notified when someone writes to you?"}</span>
      <button
        className="msg-btn msg-btn-primary"
        onClick={async () => {
          try {
            await turnOnNotifications();
            notifyChanged();
            answer();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        Turn on
      </button>
      <button className="msg-btn" onClick={answer}>
        Not now
      </button>
    </div>
  );
}

// ---- The app ----

export function MessagesApp() {
  const zk = useZkState();
  const state = useMessages();
  const openId = useOpenId();
  useContactsFromVault();
  const [creating, setCreating] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const notifyOn = useNotificationsOn();
  const [profile, setProfile] = useState(() => location.hash === PROFILE_HASH);
  const [scanning, setScanning] = useState(() => location.hash === SCAN_HASH);
  // Kept up here: a new vault's recovery phrase shows after it unlocks
  const [invite, setInvite] = useState<{
    fileId: string;
    link: string;
    invitees: Invitee[];
  } | null>(null);
  const unlocked = zk.status === "unlocked" && !zk.offline;
  const open = openId ? messagesStore.get(openId) : undefined;

  useEffect(() => {
    // A key kept on this device, or back from signing in on zk.nexys.io
    if (zkSession.hasSignInAnswer() || zkSession.hasStoredKey())
      void zkSession.restore().catch(() => {});
    messagesStore.start();
    // An invite link opened while Messages is already open: the link dialog
    // reads the address as the page loads, so load it again
    const onHash = () => {
      if (location.hash.startsWith("#share:")) location.reload();
      if (location.hash === PROFILE_HASH) setProfile(true);
      if (location.hash === SCAN_HASH) setScanning(true);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Ring for messages in conversations you aren't looking at (in the Desk
  // shell, the shell does it for every tab: see ./shellWatch)
  useEffect(() => {
    if (shellWatches()) return;
    return watchMessages(messagesStore, {
      onScreen: (fileId) => {
        if (!onScreen() || !windowFocused()) return false;
        const id = openIdFromPath();
        return id === null || id === fileId;
      },
      open: (path) => {
        window.focus();
        const id = path.match(/^\/messages\/([^/?#]+)/)?.[1];
        go(id ? decodeURIComponent(id) : null);
      },
    });
  }, []);

  // An address for a conversation that's gone goes back to the list
  useEffect(() => {
    if (openId && state.status === "ready" && !open) go(null, true);
  }, [openId, open, state.status]);

  const shown = state.conversations.filter((c) => !isUnusedCode(c)).length;
  const unread = state.conversations.reduce(
    (n, c) => n + (unreadCount(c.chat, c.me) ? 1 : 0),
    0,
  );

  useEffect(() => {
    document.title = unread ? `(${unread}) Messages` : "Messages";
  }, [unread]);

  let body: React.ReactNode;
  if (!unlocked)
    body = (
      <VaultConnectScreen
        appName="Messages"
        icon={<MessageCircle size={32} />}
        appId="messages"
        description="Messages lives in your ZK Store vault, so you can talk with other Desk users. The server only relays and stores ciphertext."
        points={[
          "Every message is end-to-end encrypted",
          "Only the people in a conversation can read it",
        ]}
      />
    );
  else if (open)
    body = (
      <ChatView
        key={open.fileId}
        c={open}
        myKey={state.myKey}
        initialInvite={invite?.fileId === open.fileId ? invite : null}
        onInviteShown={() => setInvite(null)}
      />
    );
  else if (openId && state.status !== "ready")
    body = (
      <main className="msg-main">
        <div className="msg-empty">
          <span className="msg-spinner" /> Opening conversation…
        </div>
      </main>
    );
  else
    body = (
      <ConversationList
        conversations={state.conversations}
        loading={state.status === "loading"}
        error={state.error}
        onNew={() => setCreating(true)}
      />
    );

  return (
    <div className="msg-app">
      {!open && (
        <header className="msg-header">
          <h1>
            <MessageCircle size={20} /> Messages
          </h1>
          <div className="msg-header-actions">
            {unlocked && (
              <button
                className="msg-icon-btn"
                onClick={() => setScanning(true)}
                title="Scan someone's profile code"
                aria-label="Scan a code"
              >
                <ScanLine size={18} />
              </button>
            )}
            {unlocked && (
              <button
                className="msg-icon-btn"
                onClick={() => setProfile(true)}
                title="My profile code: let someone scan it to chat with you"
                aria-label="My profile code"
              >
                <QrCode size={18} />
              </button>
            )}
            {unlocked && notifySupport() !== "none" && (
              <button
                className="msg-icon-btn"
                onClick={() => setNotifications(true)}
                title={
                  notifyOn ? "Notifications are on" : "Notifications are off"
                }
                aria-label="Notifications"
              >
                {notifyOn ? <Bell size={18} /> : <BellOff size={18} />}
              </button>
            )}
            {unlocked && <VaultButton appName="Messages" iconOnly />}
            <ThemeButton />
          </div>
        </header>
      )}
      {!open && unlocked && state.status === "ready" && <NotificationOffer />}
      {body}
      <footer className="msg-status-bar">
        <span>
          {unlocked
            ? `${shown} conversation${shown === 1 ? "" : "s"}`
            : "Not connected"}
        </span>
        <div className="msg-status-right">
          <InstallButton appId="messages" />
          <ProductSwitcher currentProduct="messages" />
        </div>
      </footer>
      {notifications && (
        <NotificationsDialog onClose={() => setNotifications(false)} />
      )}
      {creating && (
        <NewConversationDialog
          myName={state.myName}
          onClose={() => setCreating(false)}
          onCreated={(fileId, link, invitees) => {
            setCreating(false);
            if (link) setInvite({ fileId, link, invitees });
            go(fileId);
          }}
        />
      )}
      {profile && unlocked && (
        <ProfileDialog
          onClose={() => {
            setProfile(false);
            if (location.hash === PROFILE_HASH)
              history.replaceState({}, "", location.pathname);
          }}
          onOpenChat={(fileId) => {
            setProfile(false);
            go(fileId);
          }}
          onScan={() => {
            setProfile(false);
            setScanning(true);
          }}
        />
      )}
      {scanning && unlocked && (
        <QrScanner
          onClose={() => {
            setScanning(false);
            if (location.hash === SCAN_HASH)
              history.replaceState({}, "", location.pathname);
          }}
          onFound={(hash) => {
            setScanning(false);
            // Opens like a link would: the profile or invite dialog takes it
            location.hash = hash;
          }}
        />
      )}
      <HelloLinkDialog onOpen={(fileId) => go(fileId, true)} />
      <ShareLinkDialog
        appName="Messages"
        noun="conversation"
        onOpen={(fileId) => {
          void messagesStore.reload().then(() => go(fileId, true));
        }}
      />
    </div>
  );
}
