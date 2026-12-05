import React, { useEffect, useRef, useState } from "react";
import { Loader2, Lock, LockOpen, Send, X } from "lucide-react";
import type { MailMessage } from "./mailbox";
import { replyRecipients } from "./mailbox";
import {
  formatAddress,
  parseAddressList,
  type Address,
  type OutgoingMail,
} from "./mime";
import type { SendResult } from "./mailServer";
import { RecipientInput } from "@desk/people/ui/People";

export interface ComposeDraft {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  replyTo?: MailMessage;
}

export function draftFor(
  mode: "new" | "reply" | "replyAll" | "forward",
  m?: MailMessage,
  body?: string,
  self: string[] = [],
): ComposeDraft {
  if (mode === "new" || !m)
    return { to: "", cc: "", bcc: "", subject: "", text: "" };
  const when = new Date(m.receivedAt).toLocaleString();
  const who = formatAddress(m.from);
  const original = body ?? m.text;
  if (mode === "forward") {
    const subject = /^fwd?:/i.test(m.subject ?? "")
      ? (m.subject ?? "")
      : `Fwd: ${m.subject ?? ""}`;
    return {
      to: "",
      cc: "",
      bcc: "",
      subject,
      text: `\n\n---------- Forwarded message ----------\nFrom: ${who}\nDate: ${when}\nSubject: ${m.subject ?? ""}\nTo: ${m.to.map(formatAddress).join(", ")}\n\n${original}`,
    };
  }
  const { to, cc } = replyRecipients(m, mode === "replyAll", self);
  const subject = /^re:/i.test(m.subject ?? "")
    ? (m.subject ?? "")
    : `Re: ${m.subject ?? ""}`;
  const quoted = original
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
  return {
    to: to.map(formatAddress).join(", "),
    cc: cc.map(formatAddress).join(", "),
    bcc: "",
    subject,
    text: `\n\nOn ${when}, ${who} wrote:\n${quoted}`,
    replyTo: m,
  };
}

export function ComposeDialog({
  draft,
  fromOptions,
  sendingNote,
  onSend,
  onClose,
  checkKeys,
}: {
  draft: ComposeDraft;
  /** Addresses this vault can send as; empty when sending isn't set up. */
  fromOptions: string[];
  /** Why sending is off, when it is. */
  sendingNote: string | null;
  onSend: (
    mail: OutgoingMail,
    replyTo: MailMessage | undefined,
    options: { encrypt: boolean },
  ) => Promise<SendResult>;
  onClose: () => void;
  /**
   * The addresses there's no key for (so mail to them can't be encrypted),
   * or null when your own key isn't available. Absent: no encryption.
   */
  checkKeys?: (addresses: string[]) => Promise<string[] | null>;
}) {
  const replyFrom = draft.replyTo
    ? [...draft.replyTo.to, ...draft.replyTo.cc].find((a) =>
        fromOptions.includes(a.address),
      )?.address
    : undefined;
  const [from, setFrom] = useState(replyFrom ?? fromOptions[0] ?? "");
  const [to, setTo] = useState(draft.to);
  const [cc, setCc] = useState(draft.cc);
  const [bcc, setBcc] = useState(draft.bcc);
  const [showBcc, setShowBcc] = useState(!!draft.bcc);
  const [subject, setSubject] = useState(draft.subject);
  const [text, setText] = useState(draft.text);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (draft.replyTo) {
      bodyRef.current?.focus();
      bodyRef.current?.setSelectionRange(0, 0);
    } else toRef.current?.focus();
  }, [draft.replyTo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toList = parseAddressList(to);
  const canSend = !!from && toList.length > 0 && !sending && !sendingNote;

  // Encryption: on by itself when there's a key for everyone; the lock
  // button turns it off (or back on).
  const everyone = [toList, parseAddressList(cc), parseAddressList(bcc)]
    .flat()
    .map((a) => a.address);
  const everyoneKey = everyone.join(",");
  const [missing, setMissing] = useState<string[] | null>(null);
  const [encryptChoice, setEncryptChoice] = useState<boolean | null>(null);
  useEffect(() => {
    if (!checkKeys || !everyoneKey) {
      setMissing(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(() => {
      checkKeys(everyoneKey.split(","))
        .then((m) => !cancelled && setMissing(m))
        .catch(() => !cancelled && setMissing(null));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [checkKeys, everyoneKey]);
  const canEncrypt = !!missing && missing.length === 0 && everyone.length > 0;
  const encrypt = canEncrypt && (encryptChoice ?? true);
  const lockNote =
    !checkKeys || !everyone.length || missing === null
      ? null
      : canEncrypt
        ? encrypt
          ? "Only the recipients can read this message. Click to send it unencrypted."
          : "Click to encrypt this message."
        : `No key for ${missing!.join(", ")} yet. Their key arrives with their next mail, or add it in Contacts.`;

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const self: Address = { name: null, address: from };
      const result = await onSend(
        {
          from: self,
          to: toList,
          cc: parseAddressList(cc),
          bcc: parseAddressList(bcc),
          subject,
          text,
        },
        draft.replyTo,
        { encrypt },
      );
      if (result.permanentBounces.length) {
        setError(`Bounced: ${result.permanentBounces.join(", ")}`);
        setSending(false);
        return;
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSending(false);
    }
  };

  return (
    <div
      className="mail-dialog-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="mail-compose"
        role="dialog"
        aria-label={draft.replyTo ? "Reply" : "New message"}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header className="mail-compose-head">
          <span>{draft.replyTo ? "Reply" : "New message"}</span>
          <button
            type="button"
            className="mail-icon-btn"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </header>
        <div className="mail-compose-fields">
          <label className="mail-field">
            <span>From</span>
            {fromOptions.length > 1 ? (
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                {fromOptions.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            ) : (
              <em>{from || "No sending address yet"}</em>
            )}
          </label>
          <label className="mail-field">
            <span>To</span>
            <RecipientInput
              inputRef={toRef}
              value={to}
              onChange={setTo}
              ariaLabel="To"
              placeholder="Type a name or an address"
            />
            {!showBcc && (
              <button
                type="button"
                className="mail-link"
                onClick={() => setShowBcc(true)}
              >
                Bcc
              </button>
            )}
          </label>
          <label className="mail-field">
            <span>Cc</span>
            <RecipientInput value={cc} onChange={setCc} ariaLabel="Cc" />
          </label>
          {showBcc && (
            <label className="mail-field">
              <span>Bcc</span>
              <RecipientInput value={bcc} onChange={setBcc} ariaLabel="Bcc" />
            </label>
          )}
          <label className="mail-field">
            <span>Subject</span>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
        </div>
        <textarea
          ref={bodyRef}
          className="mail-compose-body"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void submit();
          }}
          aria-label="Message"
        />
        <footer className="mail-compose-foot">
          <button
            type="submit"
            className="mail-btn is-primary"
            disabled={!canSend}
          >
            {sending ? (
              <Loader2 size={16} className="mail-spin" />
            ) : (
              <Send size={16} />
            )}
            {sending ? "Sending…" : "Send"}
          </button>
          {lockNote && (
            <button
              type="button"
              className={`mail-lock${encrypt ? " is-on" : ""}`}
              disabled={!canEncrypt}
              aria-pressed={encrypt}
              title={lockNote}
              onClick={() => setEncryptChoice(!encrypt)}
            >
              {encrypt ? <Lock size={14} /> : <LockOpen size={14} />}
              {encrypt
                ? "Encrypted"
                : canEncrypt
                  ? "Not encrypted"
                  : `Not encrypted · no key for ${missing!.length === 1 ? missing![0] : `${missing!.length} people`}`}
            </button>
          )}
          <span className="mail-hint">⌘↵ to send · Esc to close</span>
          {(error || sendingNote) && (
            <span className="mail-compose-error">{error ?? sendingNote}</span>
          )}
        </footer>
      </form>
    </div>
  );
}
