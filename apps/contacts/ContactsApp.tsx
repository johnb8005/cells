import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  BookUser,
  Cake,
  Check,
  Copy,
  Download,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Moon,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ZkVaultDialog, useZkState } from "@desk/zk/ui/ZkVaultDialog";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import {
  displayName,
  emptyContact,
  indexLetter,
  initials,
  keyKind,
  kindLabel,
  type Address,
  type Contact,
  type ContactData,
  type ContactKey,
} from "@desk/people/contact";
import { contactsStore } from "@desk/people/contactsStore";
import { ContactEditor } from "./ContactEditor";
import { fingerprint } from "@desk/people/directory";
import { parseVCards, serializeVCards, vcfFileName } from "@desk/people/vcard";
import { contactsSync, loadFromVault, reconnect } from "@desk/people/vault";
import "./ContactsApp.css";

async function saveFile(name: string, text: string) {
  if (IS_DESKTOP) {
    const { pickSavePath, writeFileBytes } =
      await import("@desk/platform/desktopFiles");
    const path = await pickSavePath(
      name,
      [{ name: "vCard", extensions: ["vcf"] }],
      "Export contacts",
    );
    if (path) await writeFileBytes(path, text);
    return;
  }
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/vcard;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="ct-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

function Avatar({ contact, large }: { contact: ContactData; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`ct-avatar${large ? " is-large" : ""}`} aria-hidden>
      {contact.photo && !broken ? (
        <img src={contact.photo} alt="" onError={() => setBroken(true)} />
      ) : (
        <span>{initials(contact) || "?"}</span>
      )}
    </span>
  );
}

/** Everything a search can match, lower case. */
function haystack(c: Contact): string {
  return [
    displayName(c),
    c.nickname,
    c.org,
    c.title,
    ...c.emails.map((e) => e.value),
    ...c.phones.map((p) => p.value),
    ...c.phones.map((p) => p.value.replace(/[^\d+]/g, "")),
    ...c.categories,
  ]
    .join("\n")
    .toLowerCase();
}

function subtitle(c: Contact): string {
  if (c.org || c.title) return [c.title, c.org].filter(Boolean).join(", ");
  return c.emails[0]?.value ?? c.phones[0]?.value ?? "";
}

function formatAddress(a: Address): string {
  const cityLine = [a.locality, a.region, a.postalCode]
    .filter(Boolean)
    .join(" ");
  return [a.poBox, a.extended, a.street, cityLine, a.country]
    .filter(Boolean)
    .join("\n");
}

function formatBirthday(b: string): string {
  const noYear = b.startsWith("--");
  const date = new Date(
    Date.UTC(
      noYear ? 2000 : +b.slice(0, 4),
      +b.slice(-5, -3) - 1,
      +b.slice(-2),
    ),
  );
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: noYear ? undefined : "numeric",
    timeZone: "UTC",
  });
}

function KeyCard({ k }: { k: ContactKey }) {
  const [fp, setFp] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    fingerprint(k)
      .then((f) => live && setFp(f))
      .catch(() => live && setFp(null));
    return () => {
      live = false;
    };
  }, [k.value]);
  const preview = k.value.startsWith("data:")
    ? k.value.replace(/^data:[^,]*,/, "")
    : k.value
        .replace(/-----(BEGIN|END)[^-]+-----/g, "")
        .replace(/\s+/g, " ")
        .trim();
  const isLink = /^https?:\/\//i.test(k.value.trim());
  return (
    <div className="ct-key">
      <div className="ct-key-head">
        <span className="ct-key-badge">
          <KeyRound size={13} /> {keyKind(k)}
        </span>
        {k.label && <span className="ct-key-label">{k.label}</span>}
        {k.pref && <span className="ct-key-label">Preferred</span>}
        <button
          className="ct-icon-btn is-small"
          title="Copy key"
          aria-label="Copy key"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(k.value);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* clipboard blocked */
            }
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
      </div>
      {isLink ? (
        <a
          className="ct-key-value"
          href={k.value}
          target="_blank"
          rel="noreferrer"
        >
          {k.value}
        </a>
      ) : (
        <code className="ct-key-value">{preview}</code>
      )}
      {fp && !isLink && (
        <div
          className="ct-key-fp"
          title="SHA-256 fingerprint: compare it with the person's own"
        >
          <span>Fingerprint</span>
          <code>{fp}</code>
        </div>
      )}
    </div>
  );
}

function ContactView({
  contact,
  onEdit,
  onDelete,
  onExport,
  onBack,
}: {
  contact: Contact;
  onEdit: () => void;
  onDelete: () => void;
  onExport: () => void;
  onBack: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const name = displayName(contact) || "(No name)";
  const sub = [contact.title, contact.department, contact.org]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="ct-view" aria-label={name}>
      <div className="ct-view-bar">
        <button
          className="ct-icon-btn ct-back"
          onClick={onBack}
          aria-label="Back to contacts"
          title="Back"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="ct-view-actions">
          <button className="ct-btn" onClick={onEdit}>
            <Pencil size={15} /> Edit
          </button>
          <button
            className="ct-icon-btn"
            onClick={onExport}
            title="Export as .vcf"
            aria-label="Export as .vcf"
          >
            <Download size={18} />
          </button>
          <button
            className="ct-icon-btn"
            onClick={() => setConfirming(true)}
            title="Delete"
            aria-label="Delete contact"
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>
      {confirming && (
        <div className="ct-confirm" role="alert">
          <span>Delete {name}? This removes it from every device.</span>
          <button onClick={() => setConfirming(false)}>Cancel</button>
          <button className="is-danger" onClick={onDelete}>
            Delete
          </button>
        </div>
      )}
      <header className="ct-view-head">
        <Avatar contact={contact} large />
        <h2>{name}</h2>
        {contact.nickname && (
          <p className="ct-view-nick">“{contact.nickname}”</p>
        )}
        {sub && <p className="ct-view-sub">{sub}</p>}
        <div className="ct-quick">
          {contact.emails[0] && (
            <a
              href={`mailto:${contact.emails[0].value}`}
              className="ct-quick-btn"
            >
              <Mail size={18} />
              <span>Email</span>
            </a>
          )}
          {contact.phones[0] && (
            <a
              href={`tel:${contact.phones[0].value.replace(/[^\d+]/g, "")}`}
              className="ct-quick-btn"
            >
              <Phone size={18} />
              <span>Call</span>
            </a>
          )}
        </div>
      </header>

      <div className="ct-sections">
        {contact.keys.length > 0 && (
          <section className="ct-section">
            <h3>
              <KeyRound size={16} /> Public keys
            </h3>
            {contact.keys.map((k, i) => (
              <KeyCard key={i} k={k} />
            ))}
          </section>
        )}
        {contact.emails.length > 0 && (
          <section className="ct-section">
            <h3>
              <Mail size={16} /> Email
            </h3>
            {contact.emails.map((e, i) => (
              <div className="ct-field" key={i}>
                <a href={`mailto:${e.value}`}>{e.value}</a>
                <span>{kindLabel(e)}</span>
              </div>
            ))}
          </section>
        )}
        {contact.phones.length > 0 && (
          <section className="ct-section">
            <h3>
              <Phone size={16} /> Phone
            </h3>
            {contact.phones.map((p, i) => (
              <div className="ct-field" key={i}>
                <a href={`tel:${p.value.replace(/[^\d+]/g, "")}`}>{p.value}</a>
                <span>{kindLabel(p)}</span>
              </div>
            ))}
          </section>
        )}
        {contact.addresses.length > 0 && (
          <section className="ct-section">
            <h3>
              <MapPin size={16} /> Address
            </h3>
            {contact.addresses.map((a, i) => (
              <div className="ct-field" key={i}>
                <span className="ct-pre">{formatAddress(a)}</span>
                <span>{kindLabel(a)}</span>
              </div>
            ))}
          </section>
        )}
        {contact.urls.length > 0 && (
          <section className="ct-section">
            <h3>
              <Globe size={16} /> Websites
            </h3>
            {contact.urls.map((u, i) => (
              <div className="ct-field" key={i}>
                <a
                  href={
                    /^[a-z]+:/i.test(u.value) ? u.value : `https://${u.value}`
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {u.value}
                </a>
                <span>{u.types.includes("homepage") ? "" : kindLabel(u)}</span>
              </div>
            ))}
          </section>
        )}
        {contact.birthday && (
          <section className="ct-section">
            <h3>
              <Cake size={16} /> Birthday
            </h3>
            <div className="ct-field">
              <span>{formatBirthday(contact.birthday)}</span>
            </div>
          </section>
        )}
        {contact.note && (
          <section className="ct-section">
            <h3>
              <StickyNote size={16} /> Notes
            </h3>
            <p className="ct-pre ct-note">{contact.note}</p>
          </section>
        )}
        {contact.categories.length > 0 && (
          <div className="ct-tags">
            {contact.categories.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function syncText(status: string, message: string | null): string {
  switch (status) {
    case "saving":
      return "Saving to your vault…";
    case "saved":
      return "Saved in your vault";
    case "pending":
    case "error":
      return message ?? "Waiting to save to your vault";
    default:
      return "Opening your vault…";
  }
}

/** Contacts needs the vault: this is what shows until it's unlocked. */
function ConnectScreen({
  busy,
  error,
  onConnect,
}: {
  busy: boolean;
  error: string | null;
  onConnect: () => void;
}) {
  return (
    <main className="ct-connect">
      <div className="ct-connect-card">
        <span className="ct-connect-icon">
          <BookUser size={32} />
        </span>
        <h2>Connect your vault to use Contacts</h2>
        <p>
          Your contacts and their public keys are kept end-to-end encrypted in
          your ZK Store vault, so they're the same on every device you sign in
          on. Only you can read them.
        </p>
        <ul>
          <li>
            <ShieldCheck size={16} aria-hidden /> Encrypted on this device
            before it's saved
          </li>
          <li>
            <ShieldCheck size={16} aria-hidden /> Kept as a standard vCard
            (.vcf) file you can download any time
          </li>
        </ul>
        <button
          className="ct-btn is-primary ct-connect-btn"
          onClick={onConnect}
          disabled={busy}
        >
          {busy ? (
            <>
              <Loader2 size={18} className="ct-spin" /> Opening vault…
            </>
          ) : (
            <>
              <Lock size={18} /> Connect to ZK Store
            </>
          )}
        </button>
        {error && <p className="ct-connect-error">{error}</p>}
      </div>
    </main>
  );
}

type Pane =
  | { mode: "view"; id: string }
  | { mode: "edit"; id: string }
  | { mode: "new" }
  | null;

export function ContactsApp() {
  const contacts = useSyncExternalStore(
    contactsStore.subscribe,
    contactsStore.list,
  );
  const [pane, setPane] = useState<Pane>(null);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const zk = useZkState();
  const unlocked = zk.status === "unlocked";
  const [vaultOpen, setVaultOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const sync = useSyncExternalStore(
    (cb) => contactsSync.subscribe(cb),
    () => contactsSync.getState(),
  );

  useEffect(() => {
    void reconnect();
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let cancelled = false;
    setLoading(true);
    loadFromVault()
      .catch((e) => {
        console.error("Couldn't read contacts from the vault:", e);
        if (!cancelled) setToast("Couldn't read your contacts from the vault.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [unlocked, zk.vaultId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keyboard: / or Ctrl+F searches, N adds
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!unlocked || vaultOpen) return;
      const t = e.target as HTMLElement;
      const typing = !!t.closest("input, textarea, select, [contenteditable]");
      if (
        (e.key === "/" && !typing) ||
        ((e.metaKey || e.ctrlKey) && e.key === "f")
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (
        !typing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === "n" &&
        pane?.mode !== "edit" &&
        pane?.mode !== "new"
      ) {
        e.preventDefault();
        setPane({ mode: "new" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    const words = q.split(/\s+/);
    return contacts.filter((c) => {
      const h = haystack(c);
      return words.every((w) => h.includes(w));
    });
  }, [contacts, query]);

  const groups = useMemo(() => {
    const out: { letter: string; items: Contact[] }[] = [];
    for (const c of filtered) {
      const letter = indexLetter(c);
      const last = out[out.length - 1];
      if (last?.letter === letter) last.items.push(c);
      else out.push({ letter, items: [c] });
    }
    // "#" (numbers, symbols) goes last
    out.sort((a, b) => (a.letter === "#" ? 1 : b.letter === "#" ? -1 : 0));
    return out;
  }, [filtered]);

  // A new contact or mode starts at the top
  const paneKey = pane
    ? `${pane.mode}:${pane.mode === "new" ? "" : pane.id}`
    : "";
  useEffect(() => {
    detailRef.current?.scrollTo(0, 0);
  }, [paneKey]);

  const selected =
    pane && pane.mode !== "new" ? contactsStore.get(pane.id) : undefined;
  // A contact deleted on another device closes its pane
  useEffect(() => {
    if (pane && pane.mode !== "new" && !selected) setPane(null);
  }, [pane, selected]);

  const importFiles = async (files: FileList | File[]) => {
    const list = [...files].filter(
      (f) =>
        /\.(vcf|vcard)$/i.test(f.name) ||
        f.type === "text/vcard" ||
        f.type === "text/x-vcard",
    );
    if (!list.length) {
      setToast("Choose a .vcf contacts file.");
      return;
    }
    let added = 0;
    let updated = 0;
    let lastId: string | null = null;
    for (const file of list) {
      try {
        const parsed = parseVCards(await file.text());
        const r = contactsStore.importContacts(parsed.contacts);
        added += r.added;
        updated += r.updated;
        const last = parsed.contacts[parsed.contacts.length - 1];
        if (last && parsed.contacts.length === 1)
          lastId =
            contactsStore.list().find((c) => c.uid === last.uid)?.id ??
            contactsStore
              .list()
              .find((c) => displayName(c) === displayName(last))?.id ??
            null;
      } catch (e) {
        console.error("Couldn't read contacts file:", e);
        setToast(`Couldn't read “${file.name}”.`);
        return;
      }
    }
    const total = added + updated;
    if (!total) {
      setToast("No contacts found in that file.");
      return;
    }
    setToast(
      `Imported ${total} contact${total === 1 ? "" : "s"}${updated ? ` (${updated} merged with ones you had)` : ""}`,
    );
    if (lastId && total === 1) setPane({ mode: "view", id: lastId });
  };

  const exportAll = () => {
    if (!contacts.length) {
      setToast("There are no contacts to export yet.");
      return;
    }
    void saveFile(vcfFileName("Contacts"), serializeVCards(contacts));
  };

  const footerRight = (
    <div className="ct-status-right">
      <InstallButton appId="contacts" />
      <ProductSwitcher currentProduct="contacts" />
    </div>
  );

  const vaultDialog = vaultOpen && (
    <ZkVaultDialog appName="Contacts" onClose={() => setVaultOpen(false)} />
  );

  if (!unlocked)
    return (
      <>
        <div className="ct-app">
          <header className="ct-header">
            <h1 className="ct-brand">
              <BookUser size={20} /> <span>Contacts</span>
            </h1>
            <div className="ct-spacer" />
            <ThemeButton />
          </header>
          <ConnectScreen
            busy={zk.status === "busy"}
            error={zk.error}
            onConnect={() => setVaultOpen(true)}
          />
          <footer className="ct-status-bar">
            <span>Needs your vault</span>
            {footerRight}
          </footer>
        </div>
        {vaultDialog}
      </>
    );

  const detailOpen = pane !== null;
  const withKeys = contacts.filter((c) => c.keys.length).length;

  return (
    <>
      <div
        className={`ct-app${dragging ? " is-dragging" : ""}${detailOpen ? " has-detail" : ""}`}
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
            void importFiles(e.dataTransfer.files);
        }}
      >
        <header className="ct-header">
          <h1 className="ct-brand">
            <BookUser size={20} /> <span>Contacts</span>
          </h1>
          <label className="ct-search">
            <Search size={16} aria-hidden />
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder="Search contacts"
              aria-label="Search contacts"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
                if (e.key === "Enter" && filtered[0])
                  setPane({ mode: "view", id: filtered[0].id });
              }}
            />
            {query && (
              <button
                className="ct-search-clear"
                onClick={() => setQuery("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </label>
          <div className="ct-actions">
            <button
              className="ct-icon-btn"
              onClick={() => fileRef.current?.click()}
              title="Import .vcf file"
              aria-label="Import .vcf file"
            >
              <Upload size={18} />
            </button>
            <button
              className="ct-icon-btn"
              onClick={exportAll}
              title="Export all contacts (.vcf)"
              aria-label="Export all contacts as .vcf"
            >
              <Download size={18} />
            </button>
            <button
              className="ct-icon-btn"
              onClick={() => setVaultOpen(true)}
              title="Vault"
              aria-label="Vault"
            >
              <ShieldCheck size={18} />
            </button>
            <ThemeButton />
            <button
              className="ct-btn is-primary ct-new"
              onClick={() => setPane({ mode: "new" })}
              title="New contact (N)"
            >
              <Plus size={18} /> <span>New contact</span>
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".vcf,.vcard,text/vcard,text/x-vcard"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void importFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </header>

        <main className="ct-main">
          <nav className="ct-list" aria-label="Contacts">
            {loading && !contacts.length ? (
              <div className="ct-list-empty">
                <Loader2 size={20} className="ct-spin" /> Opening your contacts…
              </div>
            ) : !contacts.length ? (
              <div className="ct-list-empty">
                <BookUser size={32} />
                <p>No contacts yet.</p>
                <p className="ct-muted">
                  Add one, or import a .vcf file exported from Google Contacts,
                  Apple Contacts or Outlook.
                </p>
                <div className="ct-list-empty-actions">
                  <button
                    className="ct-btn is-primary"
                    onClick={() => setPane({ mode: "new" })}
                  >
                    <Plus size={16} /> New contact
                  </button>
                  <button
                    className="ct-btn"
                    onClick={() => fileRef.current?.click()}
                  >
                    <Upload size={16} /> Import .vcf
                  </button>
                </div>
              </div>
            ) : !filtered.length ? (
              <div className="ct-list-empty">
                <p>No contacts match “{query}”.</p>
              </div>
            ) : (
              groups.map((g) => (
                <section key={g.letter} className="ct-letter-group">
                  <h2 className="ct-letter">{g.letter}</h2>
                  <ul>
                    {g.items.map((c) => {
                      const on =
                        pane && pane.mode !== "new" && pane.id === c.id;
                      return (
                        <li key={c.id}>
                          <button
                            className={`ct-item${on ? " is-on" : ""}`}
                            aria-current={on ? "true" : undefined}
                            onClick={() => setPane({ mode: "view", id: c.id })}
                          >
                            <Avatar contact={c} />
                            <span className="ct-item-text">
                              <span className="ct-item-name">
                                {displayName(c) || "(No name)"}
                              </span>
                              {subtitle(c) && (
                                <span className="ct-item-sub">
                                  {subtitle(c)}
                                </span>
                              )}
                            </span>
                            {c.keys.length > 0 && (
                              <KeyRound
                                size={14}
                                className="ct-item-key"
                                aria-label="Has a public key"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
          </nav>

          <section className="ct-detail" ref={detailRef}>
            {pane?.mode === "new" ? (
              <ContactEditor
                key="new"
                isNew
                initial={emptyContact()}
                onCancel={() => setPane(null)}
                onSave={(data) => {
                  const c = contactsStore.create(data);
                  setToast(`Added ${displayName(c)}`);
                  setPane({ mode: "view", id: c.id });
                }}
              />
            ) : pane?.mode === "edit" && selected ? (
              <ContactEditor
                key={`edit-${selected.id}`}
                isNew={false}
                initial={selected}
                onCancel={() => setPane({ mode: "view", id: selected.id })}
                onSave={(data) => {
                  contactsStore.update(selected.id, data);
                  setPane({ mode: "view", id: selected.id });
                }}
              />
            ) : pane?.mode === "view" && selected ? (
              <ContactView
                key={selected.id}
                contact={selected}
                onBack={() => setPane(null)}
                onEdit={() => setPane({ mode: "edit", id: selected.id })}
                onExport={() =>
                  void saveFile(
                    vcfFileName(displayName(selected) || "Contact"),
                    serializeVCards([selected]),
                  )
                }
                onDelete={() => {
                  contactsStore.delete(selected.id);
                  setToast(`Deleted ${displayName(selected) || "contact"}`);
                  setPane(null);
                }}
              />
            ) : (
              <div className="ct-detail-empty">
                <BookUser size={40} />
                <p>
                  {contacts.length
                    ? "Choose a contact to see their details and public keys."
                    : "Your contacts will show here."}
                </p>
              </div>
            )}
          </section>
        </main>

        {!detailOpen && (
          <button
            className="ct-fab"
            onClick={() => setPane({ mode: "new" })}
            aria-label="New contact"
            title="New contact"
          >
            <Plus size={26} />
          </button>
        )}

        {dragging && (
          <div className="ct-drop" aria-hidden>
            <Upload size={32} />
            Drop a .vcf file to import it
          </div>
        )}
        {toast && (
          <div className="ct-toast" role="status">
            {toast}
          </div>
        )}

        <footer className="ct-status-bar">
          <span className={`ct-sync is-${sync.status}`}>
            {loading ? (
              "Opening your contacts…"
            ) : (
              <>
                {contacts.length} contact{contacts.length === 1 ? "" : "s"}
                {withKeys ? ` · ${withKeys} with keys` : ""} ·{" "}
                {syncText(sync.status, sync.message)}
              </>
            )}
          </span>
          {footerRight}
        </footer>
      </div>
      {vaultDialog}
    </>
  );
}
