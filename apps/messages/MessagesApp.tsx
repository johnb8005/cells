import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  Send,
  ShieldCheck,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { ShareDialog, ShareLinkDialog } from "@desk/zk/ui/ShareDialog";
import { ZkVaultDialog, useZkState } from "@desk/zk/ui/ZkVaultDialog";
import { zkSession } from "@desk/zk/zkSession";
import {
  MAX_MESSAGE_LENGTH,
  formatDay,
  formatListTime,
  lastMessage,
  participants,
  seenBy,
  unreadCount,
  type ChatMessage,
} from "./chat";
import {
  MESSAGES_LIBRARY,
  messagesAppUrl,
  messagesStore,
  type Conversation,
} from "./messagesStore";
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

function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const letter = name.trim().charAt(0).toUpperCase() || "?";
  // A colour per name, the same on every device
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const hue = Math.abs(hash) % 360;
  return (
    <span
      className="msg-avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: `hsl(${hue} 55% 45%)`,
      }}
      aria-hidden
    >
      {letter}
    </span>
  );
}

// ---- Connect first ----

function ConnectGate({
  busy,
  onConnect,
}: {
  busy: boolean;
  onConnect: () => void;
}) {
  return (
    <main className="msg-main msg-gate">
      <div className="msg-gate-card">
        <span className="msg-gate-icon">
          <MessageCircle size={30} />
        </span>
        <h2>Connect to ZK Store to use Messages</h2>
        <p>
          Messages lives in your ZK Store vault, so you can talk with other Desk
          users. Every message is end-to-end encrypted: the server only relays
          and stores ciphertext.
        </p>
        <button
          className="msg-btn msg-btn-primary"
          onClick={onConnect}
          disabled={busy}
        >
          <ShieldCheck size={16} /> {busy ? "Connecting…" : "Connect"}
        </button>
      </div>
    </main>
  );
}

// ---- Conversation list ----

function preview(c: Conversation): string {
  const last = lastMessage(c.chat);
  if (!last)
    return c.startedBy ? `Started by ${c.startedBy}` : "No messages yet";
  const who = last.by === c.me ? "You" : last.name;
  return `${who}: ${last.text.replace(/\s+/g, " ")}`;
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
            in it.
          </span>
        </div>
      ) : (
        <ul className="msg-list">
          {conversations.map((c) => {
            const unread = unreadCount(c.chat, c.me);
            const last = lastMessage(c.chat);
            return (
              <li key={c.fileId}>
                <button
                  className={`msg-item${unread ? " is-unread" : ""}`}
                  onClick={() => go(c.fileId)}
                >
                  <Avatar name={c.title} />
                  <span className="msg-item-text">
                    <span className="msg-item-top">
                      <span className="msg-item-title">{c.title}</span>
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
                      <span className="msg-item-preview">{preview(c)}</span>
                      {unread > 0 && (
                        <span
                          className="msg-badge"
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
          })}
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

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="msg-overlay" onMouseDown={onClose}>
      <div
        className="msg-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="msg-dialog-header">
          <h2>{title}</h2>
          <button className="msg-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function NewConversationDialog({
  myName,
  onClose,
  onCreated,
}: {
  myName: string;
  onClose: () => void;
  onCreated: (fileId: string, link: string | null) => void;
}) {
  const [title, setTitle] = useState("");
  const [name, setName] = useState(myName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { fileId, link } = await messagesStore.create(title, name);
      onCreated(fileId, link);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="New conversation" onClose={onClose}>
      <form className="msg-form" onSubmit={create}>
        <label htmlFor="msg-new-title">Name</label>
        <input
          id="msg-new-title"
          className="msg-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Sam and me, Weekend plans…"
          maxLength={80}
          autoFocus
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
          You'll get an invite link to send to the people you want in it. Anyone
          with the link can join after signing in to their own vault.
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
            disabled={busy || !title.trim() || !name.trim()}
          >
            {busy ? "Starting…" : "Start"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InviteDialog({
  link,
  onClose,
}: {
  link: string;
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

function ChatView({
  c,
  initialInvite,
  onInviteShown,
}: {
  c: Conversation;
  initialInvite: string | null;
  onInviteShown: () => void;
}) {
  const [text, setText] = useState("");
  const [invite, setInvite] = useState<string | null>(initialInvite);
  const [manage, setManage] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastTyping = useRef(0);
  const owner = c.me === "owner";
  const others = participants(c.chat, c.me);
  const seen = seenBy(c.chat, c.me);
  const typing = Object.entries(c.typing)
    .filter(([by]) => by !== c.me)
    .map(([, name]) => name);
  const status = liveLabel(c);

  useEffect(() => {
    if (initialInvite) onInviteShown();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the newest message in view
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [c.chat.messages.length, typing.length]);

  // Seen while it's on screen
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === "visible")
        messagesStore.markRead(c.fileId);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [c.fileId, c.chat.messages.length]);

  const send = () => {
    if (!text.trim()) return;
    messagesStore.send(c.fileId, text);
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
    if (link) setInvite(link);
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
    const mine = m.by === c.me;
    const first = !previous || previous.by !== m.by;
    rows.push(
      <div
        key={m.id}
        className={`msg-row${mine ? " is-mine" : ""}${first ? " is-first" : ""}`}
      >
        {!mine && first && <span className="msg-author">{m.name}</span>}
        <div className="msg-bubble">
          <span className="msg-text">{m.text}</span>
          <time className="msg-time" dateTime={new Date(m.at).toISOString()}>
            {new Date(m.at).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </time>
        </div>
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
        <Avatar name={c.title} size={34} />
        <div className="msg-chat-title">
          <h1>{c.title}</h1>
          <span className="msg-chat-sub">
            {status ||
              (others.length
                ? `You, ${others.join(", ")}`
                : owner
                  ? "Only you so far: invite someone"
                  : `Started by ${c.startedBy ?? "someone"}`)}
          </span>
        </div>
        {owner && (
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
      {invite && <InviteDialog link={invite} onClose={() => setInvite(null)} />}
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

// ---- The app ----

export function MessagesApp() {
  const zk = useZkState();
  const state = useMessages();
  const openId = useOpenId();
  const [creating, setCreating] = useState(false);
  // Kept up here: a new vault's recovery phrase shows after it unlocks
  const [connecting, setConnecting] = useState(false);
  const [invite, setInvite] = useState<{ fileId: string; link: string } | null>(
    null,
  );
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
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // An address for a conversation that's gone goes back to the list
  useEffect(() => {
    if (openId && state.status === "ready" && !open) go(null, true);
  }, [openId, open, state.status]);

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
      <ConnectGate
        busy={zk.status === "busy"}
        onConnect={() => setConnecting(true)}
      />
    );
  else if (open)
    body = (
      <ChatView
        key={open.fileId}
        c={open}
        initialInvite={invite?.fileId === open.fileId ? invite.link : null}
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
            <ThemeButton />
          </div>
        </header>
      )}
      {body}
      <footer className="msg-status-bar">
        <span>
          {unlocked
            ? `${state.conversations.length} conversation${state.conversations.length === 1 ? "" : "s"}`
            : "Not connected"}
        </span>
        <div className="msg-status-right">
          <InstallButton appId="messages" />
          <ProductSwitcher currentProduct="messages" />
        </div>
      </footer>
      {connecting && (
        <ZkVaultDialog
          appName="Messages"
          onClose={() => setConnecting(false)}
        />
      )}
      {creating && (
        <NewConversationDialog
          myName={state.myName}
          onClose={() => setCreating(false)}
          onCreated={(fileId, link) => {
            setCreating(false);
            if (link) setInvite({ fileId, link });
            go(fileId);
          }}
        />
      )}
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
