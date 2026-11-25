import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { LivePeople } from "@desk/zk/ui/LivePeople";
import { presence } from "./live";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  CheckSquare,
  ChevronDown,
  Cloud,
  Code,
  Download,
  Eye,
  FileCode,
  FileText,
  FolderOpen,
  Highlighter,
  Image,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  MessageSquarePlus,
  List,
  ListOrdered,
  Minus,
  Moon,
  Plus,
  Printer,
  Quote,
  Redo2,
  RemoveFormatting,
  Save,
  X,
  Search,
  SeparatorHorizontal,
  Strikethrough,
  Subscript,
  Sun,
  Superscript,
  Table,
  Underline,
  Undo2,
  ArrowUpDown,
  Hash,
  PanelTop,
  ListTree,
  FileCog,
  FilePenLine,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { zoomIn, zoomOut, zoomStore } from "./editor/zoom";
import { zoomToOnePage, zoomToPageWidth } from "./ZoomControl";
import { BULLET_STYLES, NUMBER_STYLES } from "./editor/listStyles";
import { documentStore } from "./documentStore";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import type { EditorApi, EditorCommand, FormatState } from "./DocumentEditor";
import { BLOCK_STYLES, LINE_SPACINGS, type BlockStyle } from "./editor/blocks";
import { docxToDocument, htmlToDocx } from "./editor/docx";
import { markdownToHtml } from "./editor/html";
import { IMAGE_ACCEPT } from "./editor/images";
import { TablePicker } from "./TableControls";
import type { TableCommand } from "./DocumentEditor";
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  closeWindow,
  fileNameOf,
  onRecentFilesChange,
  recentFiles,
} from "@desk/platform/desktopFiles";
import * as desktopFile from "./desktopFile";
import "./DocsToolbar.css";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
const MOD = isMac ? "⌘" : "Ctrl+";
const ALT = isMac ? "⌥" : "Alt+";
const SHIFT = isMac ? "⇧" : "Shift+";

export const FONT_FAMILIES = [
  "Arial",
  "Calibri",
  "Comic Sans MS",
  "Courier New",
  "Garamond",
  "Georgia",
  "Helvetica",
  "Tahoma",
  "Times New Roman",
  "Trebuchet MS",
  "Verdana",
];

export const FONT_SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 30, 36, 48, 60, 72];

const PALETTE = [
  [
    "#000000",
    "#434343",
    "#666666",
    "#999999",
    "#b7b7b7",
    "#cccccc",
    "#d9d9d9",
    "#efefef",
    "#f3f3f3",
    "#ffffff",
  ],
  [
    "#980000",
    "#ff0000",
    "#ff9900",
    "#ffff00",
    "#00ff00",
    "#00ffff",
    "#4a86e8",
    "#0000ff",
    "#9900ff",
    "#ff00ff",
  ],
  [
    "#e6b8af",
    "#f4cccc",
    "#fce5cd",
    "#fff2cc",
    "#d9ead3",
    "#d0e0e3",
    "#c9daf8",
    "#cfe2f3",
    "#d9d2e9",
    "#ead1dc",
  ],
  [
    "#dd7e6b",
    "#ea9999",
    "#f9cb9c",
    "#ffe599",
    "#b6d7a8",
    "#a2c4c9",
    "#a4c2f4",
    "#9fc5e8",
    "#b4a7d6",
    "#d5a6bd",
  ],
  [
    "#a61c00",
    "#cc0000",
    "#e69138",
    "#f1c232",
    "#6aa84f",
    "#45818e",
    "#3c78d8",
    "#3d85c6",
    "#674ea7",
    "#a64d79",
  ],
  [
    "#5b0f00",
    "#660000",
    "#783f04",
    "#7f6000",
    "#274e13",
    "#0c343d",
    "#1c4587",
    "#073763",
    "#20124d",
    "#4c1130",
  ],
];

/** Keep the editor's selection when clicking toolbar buttons. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileName(ext: string) {
  const title = documentStore.getTitle().trim() || "Untitled Document";
  return `${title.replace(/[\\/:*?"<>|]/g, "-")}.${ext}`;
}

function pickFile(
  accept: string,
  onFile: (file: File) => void,
  multiple = false,
) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => {
    for (const file of Array.from(input.files ?? [])) onFile(file);
  };
  input.click();
}

// ---------- dropdown ----------

type OpenMenu = string | null;

function useOutsideClose(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

interface MenuItem {
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  onSelect: () => void;
  checked?: boolean;
  disabled?: boolean;
}
type MenuEntry = MenuItem | "divider";

function MenuList({
  items,
  onDone,
}: {
  items: MenuEntry[];
  onDone: () => void;
}) {
  return (
    <div className="toolbar-dropdown" role="menu">
      {items.map((item, i) =>
        item === "divider" ? (
          <div key={i} className="dropdown-divider" />
        ) : (
          <button
            key={item.label}
            role="menuitem"
            disabled={item.disabled}
            className={item.checked ? "checked" : undefined}
            onMouseDown={keepFocus}
            onClick={() => {
              onDone();
              item.onSelect();
            }}
          >
            <span className="menu-icon">{item.icon}</span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && (
              <span className="menu-shortcut">{item.shortcut}</span>
            )}
          </button>
        ),
      )}
    </div>
  );
}

// ---------- toolbar ----------

interface DocsToolbarProps {
  editor: EditorApi | null;
  state: FormatState;
  title: string;
  onTitleChange: (title: string) => void;
  onToggleCloud?: () => void;
  cloudOpen?: boolean;
  onRequestLink: () => void;
  onRequestFind?: (replace: boolean) => void;
  onRequestHeaderFooter?: () => void;
  onRequestPageSetup?: () => void;
}

export function DocsToolbar({
  editor,
  state,
  title,
  onTitleChange,
  onToggleCloud,
  cloudOpen,
  onRequestLink,
  onRequestFind,
  onRequestHeaderFooter,
  onRequestPageSetup,
}: DocsToolbarProps) {
  const [open, setOpen] = useState<OpenMenu>(null);
  const tracking = useSyncExternalStore(
    (listener) => documentStore.subscribe(listener),
    () => !!documentStore.getDocument().trackChanges,
  );
  const barRef = useRef<HTMLDivElement>(null);
  const { resolvedTheme } = useTheme();
  const [textColor, setTextColor] = useState("#ff0000");
  const [highlight, setHighlight] = useState("#ffff00");
  const [sizeText, setSizeText] = useState(String(state.fontSize));

  useEffect(() => setSizeText(String(state.fontSize)), [state.fontSize]);

  const close = () => setOpen(null);
  useOutsideClose(barRef, open !== null, close);
  const toggle = (name: string) => setOpen((o) => (o === name ? null : name));

  const run = (cmd: EditorCommand) => editor?.exec(cmd);

  // ---------- file ----------

  const newDocument = () => {
    if (confirm("Start a new document? The current one will be replaced.")) {
      documentStore.newDocument();
      window.location.reload();
    }
  };

  const openDocx = () =>
    pickFile(".docx", async (file) => {
      try {
        const { content, headerFooter, pageSetup } = await docxToDocument(
          await file.arrayBuffer(),
        );
        // A new document, so one kept in the vault isn't overwritten
        documentStore.newDocument();
        documentStore.setContent(content);
        documentStore.setHeaderFooter(headerFooter);
        documentStore.setPageSetup(pageSetup);
        documentStore.setTitle(file.name.replace(/\.docx$/i, ""));
        window.location.reload();
      } catch (err) {
        console.error("Failed to import DOCX:", err);
        alert("Couldn't open this Word file.");
      }
    });

  const openMarkdown = () =>
    pickFile(".md,.markdown,.txt", async (file) => {
      const content = markdownToHtml(await file.text());
      documentStore.newDocument();
      documentStore.setContent(content);
      documentStore.setTitle(file.name.replace(/\.(md|markdown|txt)$/i, ""));
      window.location.reload();
    });

  const downloadDocx = async () => {
    try {
      const { Packer } = await import("docx");
      const doc = await htmlToDocx(
        documentStore.getContent(),
        documentStore.getTitle(),
        documentStore.getDocument().headerFooter,
        documentStore.getDocument().pageSetup,
      );
      download(await Packer.toBlob(doc), fileName("docx"));
    } catch (err) {
      console.error("Failed to export DOCX:", err);
      alert("Couldn't create the Word file.");
    }
  };

  // Desktop app: files on disk instead of uploads and downloads
  const [recent, setRecent] = useState(() =>
    IS_DESKTOP ? recentFiles("letter") : [],
  );
  useEffect(() => {
    if (!IS_DESKTOP) return;
    return onRecentFilesChange(() => setRecent(recentFiles("letter")));
  }, []);
  const saveFile = (as: boolean) => {
    editor?.flush();
    void (as ? desktopFile.saveAs() : desktopFile.save());
  };
  const recentItems: MenuEntry[] = recent
    .filter((f) => f.path !== desktopFile.filePath())
    .slice(0, 6)
    .map((f, _i, list) => {
      const name = fileNameOf(f.path);
      // Two files with one name: tell them apart by their folder
      const twin = list.some((o) => o !== f && fileNameOf(o.path) === name);
      return {
        label: twin ? f.path : name,
        icon: <FileText size={16} />,
        onSelect: () => desktopFile.openPath(f.path),
      };
    });
  const desktopFileItems: MenuEntry[] = [
    {
      label: "New document",
      icon: <Plus size={16} />,
      shortcut: `${MOD}N`,
      onSelect: desktopFile.newDocument,
    },
    {
      label: "Open…",
      icon: <FolderOpen size={16} />,
      shortcut: `${MOD}O`,
      onSelect: () => void desktopFile.openFiles(),
    },
    ...(recentItems.length ? (["divider", ...recentItems] as MenuEntry[]) : []),
    "divider",
    {
      label: "Save",
      icon: <Save size={16} />,
      shortcut: `${MOD}S`,
      onSelect: () => saveFile(false),
    },
    {
      label: "Save As…",
      shortcut: isMac ? "⇧⌘S" : "Ctrl+Shift+S",
      onSelect: () => saveFile(true),
    },
    "divider",
    {
      label: "Page setup…",
      icon: <FileCog size={16} />,
      onSelect: () => onRequestPageSetup?.(),
    },
    {
      label: "Print",
      icon: <Printer size={16} />,
      shortcut: `${MOD}P`,
      onSelect: () => window.print(),
    },
    "divider",
    {
      label: "Close window",
      icon: <X size={16} />,
      shortcut: `${MOD}W`,
      onSelect: () => void closeWindow(),
    },
  ];

  const webFileItems: MenuEntry[] = [
    { label: "New document", icon: <Plus size={16} />, onSelect: newDocument },
    "divider",
    {
      label: "Open Word file (.docx)…",
      icon: <FolderOpen size={16} />,
      onSelect: openDocx,
    },
    {
      label: "Open Markdown or text…",
      icon: <FolderOpen size={16} />,
      onSelect: openMarkdown,
    },
    "divider",
    {
      label: "Download as Word (.docx)",
      icon: <Download size={16} />,
      onSelect: downloadDocx,
    },
    {
      label: "Download as Markdown (.md)",
      icon: <Download size={16} />,
      onSelect: () =>
        download(
          new Blob([documentStore.exportMarkdown()], { type: "text/markdown" }),
          fileName("md"),
        ),
    },
    {
      label: "Download as web page (.html)",
      icon: <Download size={16} />,
      onSelect: () =>
        download(
          new Blob([documentStore.exportHtml()], { type: "text/html" }),
          fileName("html"),
        ),
    },
    {
      // the print dialog's "Save as PDF" makes a real, selectable PDF
      label: "Download as PDF (Print → Save as PDF)",
      icon: <Download size={16} />,
      onSelect: () => window.print(),
    },
    "divider",
    {
      label: "Page setup…",
      icon: <FileCog size={16} />,
      onSelect: () => onRequestPageSetup?.(),
    },
    {
      label: "Print",
      icon: <Printer size={16} />,
      shortcut: `${MOD}P`,
      onSelect: () => window.print(),
    },
  ];

  const editItems: MenuEntry[] = [
    {
      label: "Undo",
      icon: <Undo2 size={16} />,
      shortcut: `${MOD}Z`,
      disabled: !state.canUndo,
      onSelect: () => editor?.undo(),
    },
    {
      label: "Redo",
      icon: <Redo2 size={16} />,
      shortcut: isMac ? "⇧⌘Z" : "Ctrl+Y",
      disabled: !state.canRedo,
      onSelect: () => editor?.redo(),
    },
    "divider",
    {
      label: "Select all",
      shortcut: `${MOD}A`,
      onSelect: () => run("selectAll"),
    },
    ...(onRequestFind
      ? ([
          "divider",
          {
            label: "Find",
            icon: <Search size={16} />,
            shortcut: `${MOD}F`,
            onSelect: () => onRequestFind(false),
          },
          {
            label: "Find and replace",
            shortcut: isMac ? "⇧⌘H" : "Ctrl+H",
            onSelect: () => onRequestFind(true),
          },
        ] as MenuEntry[])
      : []),
    "divider",
    {
      label: "Track changes",
      icon: <FilePenLine size={16} />,
      checked: tracking,
      onSelect: () => documentStore.setTrackChanges(!tracking),
    },
  ];

  const viewItems: MenuEntry[] = [
    {
      label: "Markdown source",
      icon: <FileCode size={16} />,
      checked: state.sourceView,
      onSelect: () => editor?.toggleSource(),
    },
    {
      label: resolvedTheme === "light" ? "Dark mode" : "Light mode",
      icon: resolvedTheme === "light" ? <Moon size={16} /> : <Sun size={16} />,
      onSelect: () => themeStore.toggleTheme(),
    },
    "divider",
    {
      label: "Zoom in",
      icon: <ZoomIn size={16} />,
      onSelect: () => zoomStore.set(zoomIn(zoomStore.get())),
    },
    {
      label: "Zoom out",
      icon: <ZoomOut size={16} />,
      onSelect: () => zoomStore.set(zoomOut(zoomStore.get())),
    },
    { label: "Zoom to 100%", onSelect: () => zoomStore.set(100) },
    { label: "Page width", onSelect: zoomToPageWidth },
    { label: "One page", onSelect: zoomToOnePage },
  ];

  const insertItems: MenuEntry[] = [
    {
      label: "Image from your computer…",
      icon: <ImagePlus size={16} />,
      onSelect: () =>
        pickFile(
          IMAGE_ACCEPT,
          (file) => void editor?.insertImageFiles([file]),
          true,
        ),
    },
    {
      label: "Image by URL…",
      icon: <Image size={16} />,
      onSelect: () => {
        const url = prompt("Address of the picture (https://…)")?.trim();
        if (url) editor?.insertImage(url);
      },
    },
    {
      label: "Table…",
      icon: <Table size={16} />,
      onSelect: () => setOpen("insertTable"),
    },
    {
      label: "Link…",
      icon: <Link2 size={16} />,
      shortcut: `${MOD}K`,
      onSelect: onRequestLink,
    },
    "divider",
    {
      label: "Horizontal line",
      icon: <Minus size={16} />,
      onSelect: () => run("horizontalRule"),
    },
    {
      label: "Page break",
      icon: <SeparatorHorizontal size={16} />,
      shortcut: `${MOD}Enter`,
      onSelect: () => run("pageBreak"),
    },
    {
      label: "Header & footer…",
      icon: <PanelTop size={16} />,
      onSelect: () => onRequestHeaderFooter?.(),
    },
    {
      label: "Page numbers…",
      icon: <Hash size={16} />,
      onSelect: () => onRequestHeaderFooter?.(),
    },
    {
      label: "Comment",
      icon: <MessageSquarePlus size={16} />,
      shortcut: `${MOD}${ALT}M`,
      onSelect: () => run("comment"),
    },
    {
      label: "Footnote",
      icon: <Superscript size={16} />,
      shortcut: `${MOD}${ALT}F`,
      onSelect: () => run("footnote"),
    },
    {
      label: "Table of contents",
      icon: <ListTree size={16} />,
      onSelect: () => editor?.insertToc(),
    },
    ...(editor?.root()?.querySelector(".doc-toc")
      ? [
          {
            label: "Remove table of contents",
            icon: <ListTree size={16} />,
            onSelect: () =>
              editor.change((root) =>
                root.querySelectorAll(".doc-toc").forEach((t) => t.remove()),
              ),
          },
        ]
      : []),
    "divider",
    {
      label: "Code block",
      icon: <Code size={16} />,
      onSelect: () => run("codeBlock"),
    },
    { label: "Quote", icon: <Quote size={16} />, onSelect: () => run("quote") },
  ];

  const formatItems: MenuEntry[] = [
    {
      label: "Bold",
      icon: <Bold size={16} />,
      shortcut: `${MOD}B`,
      checked: state.bold,
      onSelect: () => run("bold"),
    },
    {
      label: "Italic",
      icon: <Italic size={16} />,
      shortcut: `${MOD}I`,
      checked: state.italic,
      onSelect: () => run("italic"),
    },
    {
      label: "Underline",
      icon: <Underline size={16} />,
      shortcut: `${MOD}U`,
      checked: state.underline,
      onSelect: () => run("underline"),
    },
    {
      label: "Strikethrough",
      icon: <Strikethrough size={16} />,
      shortcut: `${MOD}${SHIFT}X`,
      checked: state.strikeThrough,
      onSelect: () => run("strikeThrough"),
    },
    {
      label: "Superscript",
      icon: <Superscript size={16} />,
      shortcut: `${MOD}.`,
      checked: state.superscript,
      onSelect: () => run("superscript"),
    },
    {
      label: "Subscript",
      icon: <Subscript size={16} />,
      shortcut: `${MOD},`,
      checked: state.subscript,
      onSelect: () => run("subscript"),
    },
    "divider",
    ...BLOCK_STYLES.map((s): MenuItem => ({
      label: s.label,
      checked: state.blockStyle === s.id,
      shortcut: s.shortcut ? `${MOD}${ALT}${s.shortcut}` : undefined,
      onSelect: () => editor?.setBlockStyle(s.id),
    })),
    ...(state.inTable
      ? ([
          "divider",
          ...(
            [
              ["rowAbove", "Insert row above"],
              ["rowBelow", "Insert row below"],
              ["columnLeft", "Insert column left"],
              ["columnRight", "Insert column right"],
              ["headerRow", "Table header row on/off"],
              ["deleteRow", "Delete row"],
              ["deleteColumn", "Delete column"],
              ["deleteTable", "Delete table"],
            ] as [TableCommand, string][]
          ).map(([command, label]): MenuItem => ({
            label,
            onSelect: () => editor?.table(command),
          })),
        ] as MenuEntry[])
      : []),
    "divider",
    {
      label: "Clear formatting",
      icon: <RemoveFormatting size={16} />,
      shortcut: `${MOD}\\`,
      onSelect: () => run("clearFormatting"),
    },
  ];

  const menus: [string, MenuEntry[]][] = [
    ["File", IS_DESKTOP ? desktopFileItems : webFileItems],
    ["Edit", editItems],
    ["View", viewItems],
    ["Insert", insertItems],
    ["Format", formatItems],
  ];

  // ---------- font size ----------

  const applySize = (pt: number) => {
    const size = Math.max(1, Math.min(400, Math.round(pt * 2) / 2));
    setSizeText(String(size));
    editor?.setFontSize(size);
  };

  const styleLabel =
    BLOCK_STYLES.find((s) => s.id === state.blockStyle)?.label ?? "Normal text";
  const familyLabel =
    FONT_FAMILIES.find(
      (f) => f.toLowerCase() === state.fontFamily.toLowerCase(),
    ) ?? state.fontFamily;

  const btn = (
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    active = false,
    disabled = false,
  ) => (
    <button
      className={`toolbar-btn${active ? " active" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={keepFocus}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  const colorPanel = (
    current: string | null,
    onPick: (c: string | null) => void,
    noneLabel: string,
  ) => (
    <div className="toolbar-dropdown color-dropdown" onMouseDown={keepFocus}>
      <button
        className="color-none"
        onClick={() => {
          close();
          onPick(null);
        }}
      >
        {noneLabel}
      </button>
      <div className="color-grid">
        {PALETTE.flat().map((c) => (
          <button
            key={c}
            className={`color-swatch${current === c ? " selected" : ""}`}
            style={{ background: c }}
            title={c}
            aria-label={c}
            onClick={() => {
              close();
              onPick(c);
            }}
          />
        ))}
      </div>
    </div>
  );

  return (
    <div className="docs-toolbar" ref={barRef}>
      {/* Row 1: name, menus, app buttons */}
      <div className="docs-menubar">
        <div className="toolbar-logo" title="Letters">
          <FileText size={26} />
        </div>
        <div className="docs-name-and-menus">
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Untitled Document"
            className="docs-title-input"
            aria-label="Document name"
            size={Math.max(12, title.length + 1)}
          />
          <div className="docs-menus" role="menubar">
            {menus.map(([name, items]) => (
              <div className="toolbar-menu" key={name}>
                <button
                  className={`toolbar-menu-btn${open === name ? " active" : ""}`}
                  onMouseDown={keepFocus}
                  onClick={() => toggle(name)}
                  onMouseEnter={() =>
                    open &&
                    open !== name &&
                    menus.some(([n]) => n === open) &&
                    setOpen(name)
                  }
                  aria-haspopup="menu"
                  aria-expanded={open === name}
                >
                  {name}
                </button>
                {open === name && <MenuList items={items} onDone={close} />}
                {name === "Insert" && open === "insertTable" && (
                  <TablePicker
                    onPick={(r, c) => {
                      close();
                      editor?.insertTable(r, c);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="toolbar-right">
          <LivePeople presence={presence} />
          <button
            className={`toolbar-btn${cloudOpen ? " active" : ""}`}
            onClick={onToggleCloud}
            title="Cloud storage"
          >
            <Cloud size={18} />
          </button>
          <button
            className="toolbar-btn"
            onClick={() => themeStore.toggleTheme()}
            title={`Switch to ${resolvedTheme === "light" ? "dark" : "light"} mode`}
          >
            {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </div>
      </div>

      {/* Row 2: formatting */}
      <div className="docs-formatbar" role="toolbar" aria-label="Formatting">
        <div className="toolbar-group">
          {btn(
            `Undo (${MOD}Z)`,
            <Undo2 size={18} />,
            () => editor?.undo(),
            false,
            !state.canUndo,
          )}
          {btn(
            `Redo (${isMac ? "⇧⌘Z" : "Ctrl+Y"})`,
            <Redo2 size={18} />,
            () => editor?.redo(),
            false,
            !state.canRedo,
          )}
          {btn(`Print (${MOD}P)`, <Printer size={18} />, () => window.print())}
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-menu">
          <button
            className={`toolbar-select-btn style-select${open === "style" ? " active" : ""}`}
            onMouseDown={keepFocus}
            onClick={() => toggle("style")}
            title="Paragraph style"
          >
            <span className="select-label">{styleLabel}</span>
            <ChevronDown size={14} />
          </button>
          {open === "style" && (
            <div className="toolbar-dropdown style-dropdown">
              {BLOCK_STYLES.map((s) => (
                <button
                  key={s.id}
                  className={`style-option style-${s.id}${state.blockStyle === s.id ? " checked" : ""}`}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    close();
                    editor?.setBlockStyle(s.id as BlockStyle);
                  }}
                >
                  <span className="menu-label">{s.label}</span>
                  {s.shortcut && (
                    <span className="menu-shortcut">{`${MOD}${ALT}${s.shortcut}`}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-menu">
          <button
            className={`toolbar-select-btn font-select${open === "font" ? " active" : ""}`}
            onMouseDown={keepFocus}
            onClick={() => toggle("font")}
            title="Font"
          >
            <span className="select-label">{familyLabel}</span>
            <ChevronDown size={14} />
          </button>
          {open === "font" && (
            <div className="toolbar-dropdown font-dropdown">
              {FONT_FAMILIES.map((f) => (
                <button
                  key={f}
                  className={familyLabel === f ? "checked" : undefined}
                  style={{ fontFamily: f }}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    close();
                    editor?.setFontFamily(f);
                  }}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-menu font-size-control">
          {btn("Decrease font size", <Minus size={14} />, () => {
            const smaller = [...FONT_SIZES]
              .reverse()
              .find((s) => s < state.fontSize);
            applySize(smaller ?? Math.max(1, state.fontSize - 1));
          })}
          <input
            className="font-size-input"
            aria-label="Font size"
            value={sizeText}
            onChange={(e) => setSizeText(e.target.value)}
            onFocus={(e) => {
              e.target.select();
              setOpen("size");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const n = parseFloat(sizeText);
                close();
                if (n > 0) applySize(n);
                else setSizeText(String(state.fontSize));
              } else if (e.key === "Escape") {
                setSizeText(String(state.fontSize));
                close();
                editor?.focus();
              }
            }}
          />
          {btn("Increase font size", <Plus size={14} />, () => {
            const bigger = FONT_SIZES.find((s) => s > state.fontSize);
            applySize(bigger ?? state.fontSize + 1);
          })}
          {open === "size" && (
            <div className="toolbar-dropdown size-dropdown">
              {FONT_SIZES.map((s) => (
                <button
                  key={s}
                  className={state.fontSize === s ? "checked" : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    close();
                    applySize(s);
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-group">
          {btn(
            `Bold (${MOD}B)`,
            <Bold size={18} />,
            () => run("bold"),
            state.bold,
          )}
          {btn(
            `Italic (${MOD}I)`,
            <Italic size={18} />,
            () => run("italic"),
            state.italic,
          )}
          {btn(
            `Underline (${MOD}U)`,
            <Underline size={18} />,
            () => run("underline"),
            state.underline,
          )}
          {btn(
            `Strikethrough (${MOD}${SHIFT}X)`,
            <Strikethrough size={18} />,
            () => run("strikeThrough"),
            state.strikeThrough,
          )}
          <div className="toolbar-menu split-btn">
            {btn(
              "Text colour",
              <Baseline
                size={18}
                style={{ borderBottom: `3px solid ${textColor}` }}
              />,
              () => editor?.setColor(textColor),
            )}
            <button
              className={`toolbar-btn split-arrow${open === "color" ? " active" : ""}`}
              title="Choose text colour"
              aria-label="Choose text colour"
              onMouseDown={keepFocus}
              onClick={() => toggle("color")}
            >
              <ChevronDown size={12} />
            </button>
            {open === "color" &&
              colorPanel(
                textColor,
                (c) => {
                  if (c) setTextColor(c);
                  editor?.setColor(c);
                },
                "Reset",
              )}
          </div>
          <div className="toolbar-menu split-btn">
            {btn(
              "Highlight colour",
              <Highlighter
                size={18}
                style={{ borderBottom: `3px solid ${highlight}` }}
              />,
              () => editor?.setHighlight(highlight),
            )}
            <button
              className={`toolbar-btn split-arrow${open === "highlight" ? " active" : ""}`}
              title="Choose highlight colour"
              aria-label="Choose highlight colour"
              onMouseDown={keepFocus}
              onClick={() => toggle("highlight")}
            >
              <ChevronDown size={12} />
            </button>
            {open === "highlight" &&
              colorPanel(
                highlight,
                (c) => {
                  if (c) setHighlight(c);
                  editor?.setHighlight(c);
                },
                "None",
              )}
          </div>
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-group">
          {btn(
            `Insert link (${MOD}K)`,
            <Link2 size={18} />,
            onRequestLink,
            !!state.link,
          )}
          {btn(
            `Add comment (${MOD}${ALT}M)`,
            <MessageSquarePlus size={18} />,
            () => run("comment"),
          )}
          <div className="toolbar-menu">
            {btn(
              "Insert table",
              <Table size={18} />,
              () => toggle("tableBtn"),
              open === "tableBtn",
            )}
            {open === "tableBtn" && (
              <TablePicker
                onPick={(r, c) => {
                  close();
                  editor?.insertTable(r, c);
                }}
              />
            )}
          </div>
          {btn("Insert image", <ImagePlus size={18} />, () =>
            pickFile(
              IMAGE_ACCEPT,
              (file) => void editor?.insertImageFiles([file]),
              true,
            ),
          )}
          {btn(
            `Clear formatting (${MOD}\\)`,
            <RemoveFormatting size={18} />,
            () => run("clearFormatting"),
          )}
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-group">
          {btn(
            `Left align (${MOD}${SHIFT}L)`,
            <AlignLeft size={18} />,
            () => run("alignLeft"),
            state.align === "left",
          )}
          {btn(
            `Centre (${MOD}${SHIFT}E)`,
            <AlignCenter size={18} />,
            () => run("alignCenter"),
            state.align === "center",
          )}
          {btn(
            `Right align (${MOD}${SHIFT}R)`,
            <AlignRight size={18} />,
            () => run("alignRight"),
            state.align === "right",
          )}
          {btn(
            `Justify (${MOD}${SHIFT}J)`,
            <AlignJustify size={18} />,
            () => run("alignJustify"),
            state.align === "justify",
          )}
          <div className="toolbar-menu">
            {btn(
              "Line spacing",
              <ArrowUpDown size={18} />,
              () => toggle("spacing"),
              open === "spacing",
            )}
            {open === "spacing" && (
              <div className="toolbar-dropdown">
                {LINE_SPACINGS.map((s) => (
                  <button
                    key={s.value}
                    className={
                      (state.lineHeight ?? "") === s.value
                        ? "checked"
                        : undefined
                    }
                    onMouseDown={keepFocus}
                    onClick={() => {
                      close();
                      editor?.setLineHeight(s.value);
                    }}
                  >
                    {s.label}
                  </button>
                ))}
                <div className="dropdown-divider" />
                <button
                  className={state.lineHeight === null ? "checked" : undefined}
                  onMouseDown={keepFocus}
                  onClick={() => {
                    close();
                    editor?.setLineHeight(null);
                  }}
                >
                  Default
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="toolbar-separator" />

        <div className="toolbar-group">
          {btn(
            `Checklist (${MOD}${SHIFT}9)`,
            <CheckSquare size={18} />,
            () => run("taskList"),
            state.list === "task",
          )}
          <div className="toolbar-menu">
            {btn(
              `Bulleted list (${MOD}${SHIFT}8)`,
              <List size={18} />,
              () => run("bulletList"),
              state.list === "ul",
            )}
            <button
              className={`toolbar-btn toolbar-caret${open === "bullets" ? " active" : ""}`}
              title="Bullet library"
              aria-label="Bullet library"
              aria-expanded={open === "bullets"}
              onMouseDown={keepFocus}
              onClick={() => toggle("bullets")}
            >
              <ChevronDown size={12} />
            </button>
            {open === "bullets" && (
              <div
                className="toolbar-dropdown list-gallery"
                onMouseDown={keepFocus}
              >
                <div className="list-gallery-title">Bullet library</div>
                <div className="list-gallery-grid">
                  {BULLET_STYLES.map((b) => (
                    <button
                      key={b.id}
                      className={
                        state.list === "ul" && state.listStyle === b.id
                          ? "checked"
                          : undefined
                      }
                      title={b.label}
                      aria-label={b.label}
                      onClick={() => {
                        close();
                        editor?.setListStyle("ul", b.id);
                      }}
                    >
                      {[0, 1, 2].map((i) => (
                        <span key={i} className="list-gallery-line">
                          <span className="list-gallery-marker">{b.glyph}</span>
                          <span className="list-gallery-text" />
                        </span>
                      ))}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="toolbar-menu">
            {btn(
              `Numbered list (${MOD}${SHIFT}7)`,
              <ListOrdered size={18} />,
              () => run("numberedList"),
              state.list === "ol",
            )}
            <button
              className={`toolbar-btn toolbar-caret${open === "numbering" ? " active" : ""}`}
              title="Numbering library"
              aria-label="Numbering library"
              aria-expanded={open === "numbering"}
              onMouseDown={keepFocus}
              onClick={() => toggle("numbering")}
            >
              <ChevronDown size={12} />
            </button>
            {open === "numbering" && (
              <div
                className="toolbar-dropdown list-gallery"
                onMouseDown={keepFocus}
              >
                <div className="list-gallery-title">Numbering library</div>
                <div className="list-gallery-grid">
                  {NUMBER_STYLES.map((n) => (
                    <button
                      key={n.id}
                      className={
                        state.list === "ol" && state.listStyle === n.id
                          ? "checked"
                          : undefined
                      }
                      title={n.label}
                      aria-label={n.label}
                      onClick={() => {
                        close();
                        editor?.setListStyle("ol", n.id);
                      }}
                    >
                      {n.markers.map((m) => (
                        <span key={m} className="list-gallery-line">
                          <span className="list-gallery-marker">{m}</span>
                          <span className="list-gallery-text" />
                        </span>
                      ))}
                    </button>
                  ))}
                </div>
                <div className="dropdown-divider" />
                <button
                  disabled={state.list !== "ol"}
                  onClick={() => {
                    close();
                    editor?.restartNumbering();
                  }}
                >
                  Restart at 1
                </button>
                <button
                  disabled={state.list !== "ol"}
                  onClick={() => {
                    close();
                    editor?.continueNumbering();
                  }}
                >
                  Continue numbering
                </button>
                <button
                  disabled={state.list !== "ol"}
                  onClick={() => {
                    close();
                    const value = Number(
                      prompt("Start numbering at", "1")?.trim(),
                    );
                    if (Number.isInteger(value) && value > 0)
                      editor?.setNumberingValue(value);
                  }}
                >
                  Set numbering value…
                </button>
              </div>
            )}
          </div>
          {btn("Decrease indent", <IndentDecrease size={18} />, () =>
            run("outdent"),
          )}
          {btn("Increase indent", <IndentIncrease size={18} />, () =>
            run("indent"),
          )}
        </div>

        <div className="toolbar-spacer" />
        {btn(
          state.sourceView ? "Back to the document" : "Markdown source",
          state.sourceView ? <Eye size={18} /> : <FileCode size={18} />,
          () => editor?.toggleSource(),
          state.sourceView,
        )}
      </div>
    </div>
  );
}
