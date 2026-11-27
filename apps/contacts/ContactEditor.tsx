import React, { useRef, useState } from "react";
import { Camera, KeyRound, Plus, Upload, X } from "lucide-react";
import {
  emptyAddress,
  emptyName,
  initials,
  joinName,
  keyKind,
  kindLabel,
  type Address,
  type ContactData,
  type ContactKey,
  type Typed,
} from "@desk/people/contact";
import { normaliseBirthday } from "@desk/people/vcard";

type Kind = { value: string; label: string };

const EMAIL_KINDS: Kind[] = [
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
  { value: "other", label: "Other" },
];
const PHONE_KINDS: Kind[] = [
  { value: "cell", label: "Mobile" },
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
  { value: "main", label: "Main" },
  { value: "home,fax", label: "Home fax" },
  { value: "work,fax", label: "Work fax" },
  { value: "other", label: "Other" },
];
const URL_KINDS: Kind[] = [
  { value: "homepage", label: "Website" },
  { value: "work", label: "Work" },
  { value: "home", label: "Personal" },
  { value: "other", label: "Other" },
];
const ADDRESS_KINDS: Kind[] = [
  { value: "home", label: "Home" },
  { value: "work", label: "Work" },
  { value: "other", label: "Other" },
];

/** The select value for a row: its types, or its custom label. */
function kindValue(t: { types: string[]; label?: string }): string {
  if (t.label) return `label:${t.label}`;
  return t.types.filter((x) => x !== "voice" && x !== "text").join(",");
}

function KindSelect<T extends { types: string[]; label?: string }>({
  row,
  kinds,
  onChange,
}: {
  row: T;
  kinds: Kind[];
  onChange: (row: T) => void;
}) {
  const current = kindValue(row);
  const known = kinds.some((k) => k.value === current);
  return (
    <select
      className="ct-kind"
      value={current}
      aria-label="Kind"
      onChange={(e) => {
        const v = e.target.value;
        const next = { ...row };
        if (v.startsWith("label:")) next.label = v.slice(6);
        else {
          delete next.label;
          next.types = v ? v.split(",") : [];
        }
        onChange(next);
      }}
    >
      {!known && <option value={current}>{kindLabel(row) || "Other"}</option>}
      {kinds.map((k) => (
        <option key={k.value} value={k.value}>
          {k.label}
        </option>
      ))}
    </select>
  );
}

function TypedRows({
  title,
  rows,
  kinds,
  inputType,
  placeholder,
  onChange,
}: {
  title: string;
  rows: Typed[];
  kinds: Kind[];
  inputType: string;
  placeholder: string;
  onChange: (rows: Typed[]) => void;
}) {
  const set = (i: number, row: Typed) =>
    onChange(rows.map((r, j) => (j === i ? row : r)));
  return (
    <fieldset className="ct-group">
      <legend>{title}</legend>
      {rows.map((row, i) => (
        <div className="ct-row" key={i}>
          <KindSelect row={row} kinds={kinds} onChange={(r) => set(i, r)} />
          <input
            type={inputType}
            value={row.value}
            placeholder={placeholder}
            aria-label={title}
            onChange={(e) => set(i, { ...row, value: e.target.value })}
          />
          <button
            type="button"
            className="ct-icon-btn is-small"
            aria-label={`Remove ${title.toLowerCase()}`}
            title="Remove"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          >
            <X size={16} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="ct-add"
        onClick={() =>
          onChange([...rows, { value: "", types: [kinds[0]!.value] }])
        }
      >
        <Plus size={14} /> Add {title.toLowerCase().replace(/s$/, "")}
      </button>
    </fieldset>
  );
}

function AddressRows({
  rows,
  onChange,
}: {
  rows: Address[];
  onChange: (rows: Address[]) => void;
}) {
  const set = (i: number, row: Address) =>
    onChange(rows.map((r, j) => (j === i ? row : r)));
  const field = (
    i: number,
    row: Address,
    key: keyof Address,
    placeholder: string,
    className = "",
  ) => (
    <input
      className={className}
      value={row[key] as string}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => set(i, { ...row, [key]: e.target.value })}
    />
  );
  return (
    <fieldset className="ct-group">
      <legend>Addresses</legend>
      {rows.map((row, i) => (
        <div className="ct-address" key={i}>
          <div className="ct-row">
            <KindSelect
              row={row}
              kinds={ADDRESS_KINDS}
              onChange={(r) => set(i, r)}
            />
            {field(i, row, "street", "Street")}
            <button
              type="button"
              className="ct-icon-btn is-small"
              aria-label="Remove address"
              title="Remove"
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
            >
              <X size={16} />
            </button>
          </div>
          <div className="ct-address-grid">
            {field(i, row, "locality", "City")}
            {field(i, row, "region", "State / region")}
            {field(i, row, "postalCode", "Postal code")}
            {field(i, row, "country", "Country")}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="ct-add"
        onClick={() => onChange([...rows, emptyAddress()])}
      >
        <Plus size={14} /> Add address
      </button>
    </fieldset>
  );
}

const KEY_FILES = ".asc,.pub,.pem,.gpg,.key,.txt,.jwk,.json,.cer,.crt";

/** A key file as a key: text as it is, binary as a data: URI. */
async function keyFromFile(file: File): Promise<ContactKey> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const printable = !/[\u0000-\u0008\u000e-\u001f�]/.test(text);
  if (printable) return { value: text.trim() };
  const ext = file.name.split(".").pop()?.toLowerCase();
  const type =
    ext === "gpg" || ext === "asc"
      ? "application/pgp-keys"
      : ext === "cer" || ext === "crt"
        ? "application/pkix-cert"
        : file.type || "application/octet-stream";
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return { value: `data:${type};base64,${btoa(bin)}` };
}

function KeyRows({
  rows,
  onChange,
}: {
  rows: ContactKey[];
  onChange: (rows: ContactKey[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<number>(-1);
  const set = (i: number, row: ContactKey) =>
    onChange(rows.map((r, j) => (j === i ? row : r)));
  return (
    <fieldset className="ct-group">
      <legend>Public keys</legend>
      <p className="ct-hint">
        Paste a public key (OpenPGP, SSH, age or a JWK) so Desk apps can encrypt
        to this person and check it's them. It's saved in the vCard KEY field,
        so it travels with the contact.
      </p>
      {rows.map((row, i) => {
        return (
          <div className="ct-key-edit" key={i}>
            <div className="ct-row">
              <span className="ct-key-kind">
                <KeyRound size={14} /> {row.value.trim() ? keyKind(row) : "Key"}
              </span>
              <input
                value={row.label ?? ""}
                placeholder="Label (optional)"
                aria-label="Key label"
                onChange={(e) => {
                  const { label: _old, ...rest } = row;
                  set(
                    i,
                    e.target.value ? { ...rest, label: e.target.value } : rest,
                  );
                }}
              />
              <button
                type="button"
                className="ct-icon-btn is-small"
                title="Load from a file"
                aria-label="Load key from a file"
                onClick={() => {
                  setTarget(i);
                  fileRef.current?.click();
                }}
              >
                <Upload size={16} />
              </button>
              <button
                type="button"
                className="ct-icon-btn is-small"
                aria-label="Remove key"
                title="Remove"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                <X size={16} />
              </button>
            </div>
            <textarea
              className="ct-key-input"
              value={row.value}
              placeholder="-----BEGIN PGP PUBLIC KEY BLOCK----- … or ssh-ed25519 AAAA…"
              aria-label="Public key"
              spellCheck={false}
              rows={3}
              onChange={(e) => set(i, { ...row, value: e.target.value })}
            />
          </div>
        );
      })}
      <button
        type="button"
        className="ct-add"
        onClick={() => onChange([...rows, { value: "" }])}
      >
        <Plus size={14} /> Add public key
      </button>
      <input
        ref={fileRef}
        type="file"
        accept={KEY_FILES}
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const key = await keyFromFile(file);
          if (target >= 0 && target < rows.length)
            set(target, { ...rows[target]!, value: key.value });
          else onChange([...rows, key]);
        }}
      />
    </fieldset>
  );
}

/** Downscales a picked photo to a small JPEG data: URI. */
async function photoFromFile(file: File, size = 256): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, size / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The structured name for editing; a name only in FN is split. */
function nameParts(c: ContactData) {
  if (joinName(c.n) || !c.name.trim()) return { ...c.n };
  const words = c.name.trim().split(/\s+/);
  if (words.length === 1) return { ...emptyName(), given: words[0]! };
  return {
    ...emptyName(),
    given: words.slice(0, -1).join(" "),
    family: words[words.length - 1]!,
  };
}

export function ContactEditor({
  initial,
  isNew,
  onSave,
  onCancel,
}: {
  initial: ContactData;
  isNew: boolean;
  onSave: (data: ContactData) => void;
  onCancel: () => void;
}) {
  const [data, setData] = useState<ContactData>(() => ({
    ...initial,
    n: nameParts(initial),
  }));
  const startName = useRef(joinName(nameParts(initial)));
  const photoRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const noYear = data.birthday.startsWith("--");
  const update = (patch: Partial<ContactData>) =>
    setData((d) => ({ ...d, ...patch }));
  const setName = (key: keyof ContactData["n"], value: string) =>
    setData((d) => ({ ...d, n: { ...d.n, [key]: value } }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const joined = joinName(data.n);
    // Keep the file's formatted name unless the name was changed here
    const name =
      initial.name && joined === startName.current
        ? initial.name
        : joined || data.org.trim();
    if (
      !name &&
      !data.emails.some((x) => x.value.trim()) &&
      !data.phones.some((x) => x.value.trim())
    ) {
      setError("Add a name, a company, an email or a phone number.");
      return;
    }
    onSave({ ...data, name });
  };

  const birthdayInput = noYear
    ? `2000${data.birthday.slice(1)}`
    : data.birthday;

  return (
    <form className="ct-editor" onSubmit={save} aria-label="Edit contact">
      <div className="ct-editor-head">
        <button
          type="button"
          className="ct-avatar is-large is-button"
          onClick={() => photoRef.current?.click()}
          title={data.photo ? "Change photo" : "Add photo"}
          aria-label={data.photo ? "Change photo" : "Add photo"}
        >
          {data.photo ? (
            <img src={data.photo} alt="" />
          ) : (
            <span>{initials(data) || <Camera size={28} />}</span>
          )}
          <span className="ct-avatar-edit">
            <Camera size={14} />
          </span>
        </button>
        {data.photo && (
          <button
            type="button"
            className="ct-link-btn"
            onClick={() => update({ photo: "" })}
          >
            Remove photo
          </button>
        )}
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) update({ photo: await photoFromFile(file) });
          }}
        />
      </div>

      <fieldset className="ct-group">
        <legend>Name</legend>
        <div className="ct-grid-2">
          <input
            autoFocus={isNew}
            value={data.n.given}
            placeholder="First name"
            aria-label="First name"
            onChange={(e) => setName("given", e.target.value)}
          />
          <input
            value={data.n.family}
            placeholder="Last name"
            aria-label="Last name"
            onChange={(e) => setName("family", e.target.value)}
          />
          <input
            value={data.n.additional}
            placeholder="Middle name"
            aria-label="Middle name"
            onChange={(e) => setName("additional", e.target.value)}
          />
          <input
            value={data.nickname}
            placeholder="Nickname"
            aria-label="Nickname"
            onChange={(e) => update({ nickname: e.target.value })}
          />
        </div>
      </fieldset>

      <fieldset className="ct-group">
        <legend>Work</legend>
        <div className="ct-grid-2">
          <input
            value={data.org}
            placeholder="Company"
            aria-label="Company"
            onChange={(e) => update({ org: e.target.value })}
          />
          <input
            value={data.title}
            placeholder="Job title"
            aria-label="Job title"
            onChange={(e) => update({ title: e.target.value })}
          />
        </div>
      </fieldset>

      <TypedRows
        title="Emails"
        rows={data.emails}
        kinds={EMAIL_KINDS}
        inputType="email"
        placeholder="name@example.com"
        onChange={(emails) => update({ emails })}
      />
      <TypedRows
        title="Phones"
        rows={data.phones}
        kinds={PHONE_KINDS}
        inputType="tel"
        placeholder="+1 555 010 0000"
        onChange={(phones) => update({ phones })}
      />

      <KeyRows rows={data.keys} onChange={(keys) => update({ keys })} />

      <AddressRows
        rows={data.addresses}
        onChange={(addresses) => update({ addresses })}
      />
      <TypedRows
        title="Websites"
        rows={data.urls}
        kinds={URL_KINDS}
        inputType="url"
        placeholder="https://"
        onChange={(urls) => update({ urls })}
      />

      <fieldset className="ct-group">
        <legend>Birthday</legend>
        <div className="ct-row">
          <input
            type="date"
            value={birthdayInput}
            aria-label="Birthday"
            onChange={(e) => {
              const b = normaliseBirthday(e.target.value);
              update({
                birthday: b && noYear ? `--${b.slice(5)}` : b,
              });
            }}
          />
          <label className="ct-check">
            <input
              type="checkbox"
              checked={noYear}
              disabled={!data.birthday}
              onChange={(e) =>
                update({
                  birthday: e.target.checked
                    ? `--${data.birthday.slice(5)}`
                    : `2000${data.birthday.slice(1)}`,
                })
              }
            />
            Year unknown
          </label>
        </div>
      </fieldset>

      <fieldset className="ct-group">
        <legend>Notes</legend>
        <textarea
          className="ct-notes"
          value={data.note}
          rows={3}
          aria-label="Notes"
          onChange={(e) => update({ note: e.target.value })}
        />
      </fieldset>

      {error && <p className="ct-error">{error}</p>}

      <div className="ct-editor-foot">
        <button type="button" className="ct-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="ct-btn is-primary">
          Save
        </button>
      </div>
    </form>
  );
}
