// Your profile code, and opening someone else's.
//
// ProfileDialog shows a QR code (and can write the same link to an NFC tag)
// that holds your name, your Desk key and a fresh one-to-one conversation
// (hello.ts). HelloLinkDialog is the other side: whoever scans it adds you to
// their Contacts with your key, joins the conversation and says hi.
import React, {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BadgeCheck,
  Check,
  Copy,
  MessageCircle,
  Nfc,
  ScanLine,
  Share2,
  Smartphone,
} from "lucide-react";
import { encode } from "uqr";
import { androidAppLink, onAndroidBrowser } from "@desk/platform/shareLink";
import { loadTree, updateTree } from "@nexys/zk-store";
import { fingerprint, saveToContacts } from "@desk/people/directory";
import { deskContactKey } from "@desk/people/identity";
import { PersonAvatar } from "@desk/people/ui/People";
import { previewShareLink, joinLink } from "@desk/zk/zkShares";
import { VaultButton, useZkState } from "@desk/zk/ui/VaultConnect";
import { zkSession } from "@desk/zk/zkSession";
import { HELLO_PREFIX, helloLink, parseHello, type HelloCard } from "./hello";
import { messagesAppUrl, messagesStore } from "./messagesStore";
import { Modal } from "./Modal";

/** Opens the profile dialog: /messages#me (Contacts links here). */
export const PROFILE_HASH = "#me";

const useMessagesState = () =>
  useSyncExternalStore(messagesStore.subscribe, messagesStore.getState);

// ---- The QR code ----

/** A QR code as one SVG path, dark on white whatever the theme. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const path = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 3 });
    let d = "";
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (data[y]![x]) d += `M${x} ${y}h1v1h-1z`;
    return { d, size };
  }, [text]);
  return (
    <svg
      className="msg-qr"
      viewBox={`0 0 ${path.size} ${path.size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

// ---- NFC (Chrome on Android) ----

interface NdefWriter {
  write(message: {
    records: { recordType: "url"; data: string }[];
  }): Promise<void>;
}

const ndefReader = (): (new () => NdefWriter) | null =>
  typeof window !== "undefined" && "NDEFReader" in window
    ? (window as unknown as { NDEFReader: new () => NdefWriter }).NDEFReader
    : null;

// ---- Your code ----

type Joined = { fileId: string; name: string };

export function ProfileDialog({
  onClose,
  onOpenChat,
  onScan,
}: {
  onClose: () => void;
  onOpenChat: (fileId: string) => void;
  /** Scan their code instead. */
  onScan: () => void;
}) {
  const state = useMessagesState();
  const [name, setName] = useState(state.myName);
  const [savedName, setSavedName] = useState(state.myName);
  const [chat, setChat] = useState<{
    fileId: string;
    shareHash: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [copied, setCopied] = useState(false);
  const [nfc, setNfc] = useState<"idle" | "waiting" | "written" | "failed">(
    "idle",
  );
  const [print, setPrint] = useState("");
  const [round, setRound] = useState(0);
  const myKey = state.myKey;

  // Your name as the vault shows it to others, if Messages hasn't got it yet
  useEffect(() => {
    const key = zkSession.getUserKey();
    if (name || !key) return;
    loadTree(key)
      .then((t) => {
        const n = t.profile?.name ?? "";
        if (n) {
          setName((x) => x || n);
          setSavedName(n);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The conversation the code points at: a new one after each join
  useEffect(() => {
    let live = true;
    setChat(null);
    setError(null);
    messagesStore
      .profileChat(savedName)
      .then((c) => live && setChat(c))
      .catch(
        (e) => live && setError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  useEffect(() => {
    if (myKey) void fingerprint(myKey).then(setPrint);
  }, [myKey]);

  // Someone scanned it: they said hi, or at least joined
  const pending = chat
    ? state.conversations.find((c) => c.fileId === chat.fileId)
    : undefined;
  const hello = pending?.chat.messages.find((m) => m.by !== "owner");
  useEffect(() => {
    if (!chat || joined) return;
    const done = (who: string) => {
      setJoined({ fileId: chat.fileId, name: who });
      void messagesStore.closeProfileChat(chat.fileId).catch(() => {});
      setRound((r) => r + 1);
    };
    if (hello) return done(hello.name);
    const timer = setInterval(() => {
      messagesStore
        .membersOf(chat.fileId)
        .then((names) => names.length && done(names[0]!))
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [chat, hello, joined]);

  const card: HelloCard | null =
    chat && myKey
      ? {
          name: name.trim() || "Desk user",
          publicKey: myKey,
          shareHash: chat.shareHash,
        }
      : null;
  const link = card ? helloLink(card, messagesAppUrl()) : null;

  const saveName = async () => {
    const clean = name.trim();
    const key = zkSession.getUserKey();
    if (!clean || clean === savedName || !key) return;
    setSavedName(clean);
    await updateTree(key, (t) => {
      t.profile = { name: clean };
    }).catch(() => {});
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused
    }
  };

  const share = async () => {
    if (!link) return;
    try {
      await navigator.share({
        title: `${name.trim() || "Me"} on Desk`,
        text: "Add me on Desk and we can chat, end-to-end encrypted:",
        url: link,
      });
    } catch {
      // Cancelled
    }
  };

  const Writer = ndefReader();
  const writeTag = async () => {
    if (!link || !Writer) return;
    setNfc("waiting");
    try {
      await new Writer().write({
        records: [{ recordType: "url", data: link }],
      });
      setNfc("written");
    } catch {
      setNfc("failed");
    }
  };

  return (
    <Modal title="My profile" onClose={onClose}>
      <div className="msg-form msg-profile">
        <div className="msg-profile-who">
          <PersonAvatar className="msg-avatar" name={name || "Me"} size={48} />
          <div className="msg-profile-name">
            <label htmlFor="msg-profile-name">
              Your name, as people will see it
            </label>
            <input
              id="msg-profile-name"
              className="msg-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              maxLength={60}
              placeholder="Your name"
            />
          </div>
        </div>

        {joined && (
          <div className="msg-profile-joined" role="status">
            <BadgeCheck size={18} />
            <span>
              <strong>{joined.name}</strong> scanned your code.
            </span>
            <button
              className="msg-btn msg-btn-primary"
              onClick={() => onOpenChat(joined.fileId)}
            >
              <MessageCircle size={16} /> Open chat
            </button>
          </div>
        )}

        <div className="msg-qr-box">
          {link ? (
            <QrCode
              text={link}
              label={`QR code to add ${name || "you"} on Desk`}
            />
          ) : error ? (
            <p className="msg-error" role="alert">
              {error}
            </p>
          ) : (
            <div className="msg-empty">
              <span className="msg-spinner" />
              {myKey ? "Making your code…" : "Opening your Desk key…"}
            </div>
          )}
        </div>
        <p className="msg-hint msg-profile-hint">
          Let someone scan this with Scan in their Desk Messages, or their
          phone's camera. They add you to their Contacts with your Desk key, and
          you're in a chat together, end-to-end encrypted. Each code works once:
          after someone scans it you get a new one.
        </p>
        {print && (
          <p className="msg-hint msg-profile-print" title={print}>
            Your key <code>{print.split(" ").slice(0, 4).join(" ")}</code>
          </p>
        )}

        <div className="msg-actions msg-actions-start">
          <button className="msg-btn" onClick={copy} disabled={!link}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy link"}
          </button>
          {typeof navigator !== "undefined" && "share" in navigator && (
            <button className="msg-btn" onClick={share} disabled={!link}>
              <Share2 size={16} /> Share…
            </button>
          )}
          {Writer && (
            <button
              className="msg-btn"
              onClick={writeTag}
              disabled={!link || nfc === "waiting"}
            >
              <Nfc size={16} />
              {nfc === "waiting"
                ? "Hold a tag to your phone…"
                : nfc === "written"
                  ? "Written to tag"
                  : "Write to NFC tag"}
            </button>
          )}
        </div>
        {nfc === "failed" && (
          <p className="msg-error" role="alert">
            Couldn't write the tag. Try again, holding it still against the back
            of your phone.
          </p>
        )}
        {nfc === "written" && (
          <p className="msg-hint">
            Anyone who taps this tag with their phone opens your code. It works
            once, like the QR code: write it again after someone used it.
          </p>
        )}
        <div className="msg-actions msg-actions-split">
          <button className="msg-btn" onClick={onScan}>
            <ScanLine size={16} /> Scan their code instead
          </button>
          <button className="msg-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---- Someone else's code ----

const HELLO_KEY = "desk-messages-hello";

/** The #hello: link this page was opened with (kept through signing in). */
function helloFromPage(): string | null {
  if (location.hash.startsWith(HELLO_PREFIX)) {
    try {
      sessionStorage.setItem(HELLO_KEY, location.hash);
    } catch {
      // No session storage: the address is enough
    }
    return location.hash;
  }
  try {
    return sessionStorage.getItem(HELLO_KEY);
  } catch {
    return null;
  }
}

function forgetHello() {
  try {
    sessionStorage.removeItem(HELLO_KEY);
  } catch {
    // Nothing kept
  }
  if (location.hash.startsWith(HELLO_PREFIX))
    history.replaceState({}, "", location.pathname + location.search);
}

export function HelloLinkDialog({
  onOpen,
}: {
  onOpen: (fileId: string) => void;
}) {
  const zk = useZkState();
  const state = useMessagesState();
  const [hash, setHash] = useState(helloFromPage);
  const card = useMemo(() => (hash ? parseHello(hash) : null), [hash]);
  const [name, setName] = useState("");
  const [print, setPrint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unlocked = zk.status === "unlocked" && !zk.offline;

  useEffect(() => {
    const onHash = () => {
      if (location.hash.startsWith(HELLO_PREFIX)) setHash(helloFromPage());
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (card) void fingerprint(card.publicKey).then(setPrint);
  }, [card]);

  useEffect(() => {
    if (!name && state.myName) setName(state.myName);
  }, [state.myName, name]);

  // Your own code, opened on your own device
  const mine = !!card && !!state.myKey && card.publicKey === state.myKey;

  if (!hash) return null;
  const close = () => {
    forgetHello();
    setHash(null);
  };
  if (!card)
    return (
      <Modal title="Profile code" onClose={close}>
        <div className="msg-form">
          <p className="msg-error" role="alert">
            This link isn't a whole Desk profile code. Ask for the code again.
          </p>
          <div className="msg-actions">
            <button className="msg-btn" onClick={close}>
              Close
            </button>
          </div>
        </div>
      </Modal>
    );

  const who = card.name || "Someone";
  const connect = async () => {
    const key = zkSession.getUserKey();
    if (!key || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await zkSession.prepare();
      const preview = await previewShareLink(card.shareHash).catch(() => null);
      if (!preview)
        throw new Error(
          `This code was already used. Ask ${who} to show you their code again: it's a new one each time.`,
        );
      const fileId = await joinLink(key, preview, name.trim());
      if (!fileId) throw new Error("This code doesn't open a conversation.");
      saveToContacts({ name: who, key: deskContactKey(card.publicKey) });
      await messagesStore.reload();
      forgetHello();
      setHash(null);
      onOpen(fileId);
      await messagesStore
        .send(fileId, `👋 Hi ${who}! It's ${name.trim()}.`)
        .catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal title="Add on Desk" onClose={close}>
      <div className="msg-form msg-profile">
        <div className="msg-profile-who">
          <PersonAvatar className="msg-avatar" name={who} size={48} />
          <div className="msg-profile-name">
            <strong className="msg-profile-title">{who}</strong>
            {print && (
              <span className="msg-hint" title={print}>
                Desk key <code>{print.split(" ").slice(0, 4).join(" ")}</code>
              </span>
            )}
          </div>
        </div>
        {mine ? (
          <p className="msg-hint">
            This is your own code. Show it to someone else so they can add you.
          </p>
        ) : (
          <>
            <p className="msg-hint">
              Add {who} to your Contacts with their Desk key and start a chat
              with them. Only the two of you are in it, and it's end-to-end
              encrypted. You can check the key with {who}: it's under the code
              on their screen.
            </p>
            {unlocked ? (
              <>
                <label htmlFor="msg-hello-name">
                  Your name, as {who} will see it
                </label>
                <input
                  id="msg-hello-name"
                  className="msg-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void connect()}
                  maxLength={60}
                  autoFocus
                />
              </>
            ) : (
              <p className="msg-hint">
                Connect your vault first, or make one: it's free.
              </p>
            )}
            {onAndroidBrowser() && (
              <p className="msg-hint msg-profile-app">
                <Smartphone size={14} aria-hidden /> Have the Desk app?{" "}
                <a href={androidAppLink(location.href)}>Open this in the app</a>
              </p>
            )}
          </>
        )}
        {error && (
          <p className="msg-error" role="alert">
            {error}
          </p>
        )}
        <div className="msg-actions">
          <button className="msg-btn" onClick={close}>
            {mine ? "Close" : "Not now"}
          </button>
          {!mine &&
            (unlocked ? (
              <button
                className="msg-btn msg-btn-primary"
                onClick={() => void connect()}
                disabled={busy || !name.trim()}
              >
                {busy ? "Adding…" : `Add ${who} and say hi`}
              </button>
            ) : (
              <VaultButton appName="Messages" />
            ))}
        </div>
      </div>
    </Modal>
  );
}
