// Contacts, for the other Desk apps: who an address or a key is, with their
// photo; picking people from the address book; adding someone you met in
// Mail or Messages. Styles come in People.css, themed with the page's
// --bg-*/--text-* tokens and an accent each app passes as --people-accent.
import React, {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Check, UserPlus } from "lucide-react";
import { useZkState } from "@desk/zk/ui/ZkVaultDialog";
import {
  displayName,
  initials,
  type Contact,
  type ContactKey,
} from "../contact";
import { contactsStore } from "../contactsStore";
import { saveToContacts, searchContacts } from "../directory";
import { loadFromVault } from "../vault";
import "./People.css";

/** The address book, kept current. */
export function useContacts(): Contact[] {
  return useSyncExternalStore(contactsStore.subscribe, contactsStore.list);
}

let loadedFor: string | null = null;

/**
 * Read the address book from the vault once it's unlocked, so a device that
 * never opened Contacts still knows who's who.
 */
export function useContactsFromVault(): void {
  const zk = useZkState();
  const unlocked = zk.status === "unlocked";
  useEffect(() => {
    if (!unlocked || !zk.vaultId || loadedFor === zk.vaultId) return;
    loadedFor = zk.vaultId;
    loadFromVault().catch((e) => {
      loadedFor = null;
      console.warn("Couldn't read your contacts from the vault:", e);
    });
  }, [unlocked, zk.vaultId]);
}

function hueOf(name: string): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

function letters(name: string): string {
  const words = name
    .replace(/[<>"]/g, "")
    .split(/[\s@._-]+/)
    .filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join("")
      .toUpperCase() || "?"
  );
}

/**
 * A round picture for a person: the contact's photo, else their initials on
 * a colour that's the same for that name everywhere.
 */
export function PersonAvatar({
  contact,
  name,
  size = 36,
  className,
}: {
  contact?: Contact | null;
  /** Used when there's no contact. */
  name: string;
  size?: number;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const label = contact ? displayName(contact) : name;
  const photo = contact?.photo && !broken ? contact.photo : null;
  useEffect(() => setBroken(false), [contact?.photo]);
  return (
    <span
      className={`people-avatar${className ? ` ${className}` : ""}`}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.4,
        background: photo ? undefined : `hsl(${hueOf(label)} 55% 45%)`,
      }}
      aria-hidden
    >
      {photo ? (
        <img src={photo} alt="" onError={() => setBroken(true)} />
      ) : (
        (contact && initials(contact)) || letters(label)
      )}
    </span>
  );
}

/**
 * "Add to Contacts" for someone who isn't in the address book yet. Joins the
 * contact with the same email, key or name when there is one.
 */
export function AddToContactsButton({
  name,
  email,
  contactKey,
  className,
  onAdded,
}: {
  name: string;
  email?: string;
  contactKey?: ContactKey;
  className?: string;
  onAdded?: (contact: Contact) => void;
}) {
  const [added, setAdded] = useState(false);
  return (
    <button
      type="button"
      className={`people-add${className ? ` ${className}` : ""}`}
      disabled={added}
      onClick={() => {
        const contact = saveToContacts({ name, email, key: contactKey });
        setAdded(true);
        onAdded?.(contact);
      }}
      title={added ? "In your contacts" : "Add to Contacts"}
    >
      {added ? <Check size={14} /> : <UserPlus size={14} />}
      {added ? "Added" : "Add to Contacts"}
    </button>
  );
}

// ---- Address fields with autocomplete ----

/** The part being typed: after the last comma or semicolon. */
function lastToken(value: string): { head: string; token: string } {
  // Commas inside a quoted name don't split
  let inQuote = false;
  let cut = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '"') inQuote = !inQuote;
    else if (!inQuote && (ch === "," || ch === ";")) cut = i + 1;
  }
  return { head: value.slice(0, cut), token: value.slice(cut).trim() };
}

const quoteName = (name: string) =>
  /[",;<>@()[\]:\\]/.test(name) ? `"${name.replace(/["\\]/g, "\\$&")}"` : name;

/** "Ada Lovelace <ada@example.com>" */
export function formatContactAddress(contact: Contact, email: string): string {
  const name = displayName(contact);
  return name && name !== email ? `${quoteName(name)} <${email}>` : email;
}

interface Suggestion {
  contact: Contact;
  email: string;
}

/**
 * An address line (To, Cc…) that suggests contacts as you type: pick one
 * with the arrow keys and Enter or Tab, or click it.
 */
export function RecipientInput({
  value,
  onChange,
  inputRef,
  placeholder,
  ariaLabel,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
}) {
  const contacts = useContacts();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const { head, token } = lastToken(value);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!open || !token) return [];
    const already = new Set(
      value
        .toLowerCase()
        .match(/[^\s<>,;"]+@[^\s<>,;"]+/g)
        ?.filter((a) => a !== token.toLowerCase()) ?? [],
    );
    const out: Suggestion[] = [];
    for (const contact of searchContacts(token, 20)) {
      for (const e of contact.emails) {
        if (already.has(e.value.toLowerCase())) continue;
        out.push({ contact, email: e.value });
      }
      if (out.length >= 6) break;
    }
    return out.slice(0, 6);
    // contacts: suggest from the newest address book
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, token, value, contacts]);

  useEffect(() => setActive(0), [token]);

  const choose = (s: Suggestion) => {
    const spacer = head && !head.endsWith(" ") ? " " : "";
    onChange(`${head}${spacer}${formatContactAddress(s.contact, s.email)}, `);
    setOpen(false);
  };

  const shown = suggestions.length > 0;
  return (
    <span className="people-recipient">
      <input
        ref={inputRef}
        id={id}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${listId}-${active}` : undefined}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % suggestions.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            choose(suggestions[active]!);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setOpen(false);
          }
        }}
      />
      {shown && (
        <ul className="people-suggestions" role="listbox" id={listId}>
          {suggestions.map((s, i) => (
            <li
              key={`${s.contact.id}-${s.email}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : ""}
              // Before the input's blur closes the list
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <PersonAvatar contact={s.contact} name="" size={28} />
              <span className="people-suggestion-text">
                <span>{displayName(s.contact)}</span>
                <span className="people-dim">{s.email}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}

// ---- Picking people ----

/**
 * The address book as a list to pick people from, with a search box. People
 * `canPick` says no to are shown greyed out with `why`.
 */
export function ContactPicker({
  selected,
  onToggle,
  canPick = () => true,
  badge,
  autoFocus,
}: {
  selected: string[];
  onToggle: (contact: Contact) => void;
  canPick?: (contact: Contact) => boolean;
  /** A short note beside someone's name ("Desk key"). */
  badge?: (contact: Contact) => string | null;
  autoFocus?: boolean;
}) {
  const contacts = useContacts();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const list = useMemo(
    () => searchContacts(query, 200),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, contacts],
  );
  if (contacts.length === 0)
    return (
      <p className="people-empty">
        No contacts yet. People you add in Contacts, or from Mail and Messages,
        show up here.
      </p>
    );
  return (
    <div className="people-picker">
      <input
        ref={searchRef}
        className="people-picker-search"
        type="search"
        placeholder="Search contacts"
        aria-label="Search contacts"
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="people-picker-list">
        {list.map((c) => {
          const on = selected.includes(c.id);
          const allowed = canPick(c);
          const note = badge?.(c);
          return (
            <li key={c.id}>
              <label className={`people-pick${allowed ? "" : " is-off"}`}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!allowed && !on}
                  onChange={() => onToggle(c)}
                />
                <PersonAvatar contact={c} name="" size={30} />
                <span className="people-suggestion-text">
                  <span>{displayName(c)}</span>
                  {c.emails[0] && (
                    <span className="people-dim">{c.emails[0].value}</span>
                  )}
                </span>
                {note && <span className="people-badge">{note}</span>}
              </label>
            </li>
          );
        })}
        {list.length === 0 && <li className="people-empty">Nobody matches.</li>}
      </ul>
    </div>
  );
}
