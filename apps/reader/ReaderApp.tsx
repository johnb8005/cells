import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Download,
  FileText,
  FolderOpen,
  ListTree,
  Loader2,
  LockKeyhole,
  Moon,
  PanelLeft,
  Printer,
  RotateCw,
  Search,
  Sun,
  TriangleAlert,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { ROUTE_BASE } from "@desk/platform/config";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { saveBlob } from "@desk/platform/saveFile";
import { fileNameOf } from "@desk/platform/desktopFiles";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { openVault, useZkState } from "@desk/zk/ui/VaultConnect";
import type { VaultDoc } from "@desk/zk/zkLibrary";
import { zkSession } from "@desk/zk/zkSession";
import {
  OpenError,
  readSource,
  searchFor,
  sourceFromSearch,
  type Source,
} from "./openSource";
import {
  openPdf,
  readPageSizes,
  type PasswordRequest,
  type PdfDoc,
} from "./pdfDoc";
import { ReaderPage, ReaderThumb } from "./ReaderPage";
import { printDocument } from "./print";
import {
  drawersVaultId,
  hashOf,
  linkKey,
  newDocId,
  readLinks,
  readVaultPdf,
  saveToVault,
  syncAction,
  vaultDoc,
  vaultPdfs,
  writeLink,
  type VaultLink,
} from "./readerVault";
import {
  PAGE_MARGIN,
  PDF_TO_CSS,
  findInText,
  looksLikePdf,
  matchPieces,
  pageAt,
  parsePageNumber,
  rememberPage,
  rememberedPage,
  rotated,
  titleOf,
  zoomFor,
  zoomIn,
  zoomLabel,
  zoomOut,
  type PieceRange,
  type Size,
  type ZoomMode,
} from "./readerLogic";
import "./ReaderApp.css";

const APP_NAME = "Reader";

interface OutlineItem {
  title: string;
  dest: unknown;
  url?: string | null;
  items: OutlineItem[];
}

interface Hit {
  page: number;
  ranges: PieceRange[];
}

interface Opened {
  doc: PdfDoc;
  file: File;
  /** Where it came from, when it has an address. */
  source: Source | null;
}

type Status =
  | { kind: "start" }
  | { kind: "loading"; name?: string }
  | { kind: "locked" }
  | { kind: "error"; message: string };

/** How the PDF on screen stands with the vault. */
type VaultState =
  /** Only on this device. */
  | { kind: "none" }
  /** Opened from the vault. */
  | { kind: "vault" }
  /** Linked to a vault copy, and the same as it. */
  | { kind: "linked" }
  /** Drawers keeps this file in sync with the vault itself. */
  | { kind: "drawers" }
  /** Linked, but the vault is locked: it syncs once it's open. */
  | { kind: "paused" }
  | { kind: "busy"; text: string }
  /** Changed here and in the vault since the last sync. */
  | { kind: "conflict"; key: string; link: VaultLink; vaultId: string };

const ZOOM_CHOICES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    !!el &&
    (el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      el.isContentEditable)
  );
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="rd-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

export function ReaderApp() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [status, setStatus] = useState<Status>(() =>
    sourceFromSearch(location.search) ? { kind: "loading" } : { kind: "start" },
  );
  const [password, setPassword] = useState<PasswordRequest | null>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  const [zoomMode, setZoomMode] = useState<ZoomMode>("width");
  const [rotation, setRotation] = useState(0);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [sidebar, setSidebar] = useState<"pages" | "outline" | null>(() =>
    window.innerWidth >= 900 ? "pages" : null,
  );
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [view, setView] = useState<Size>({ width: 0, height: 0 });
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [thumbsBox, setThumbsBox] = useState<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [printing, setPrinting] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultState>({ kind: "none" });
  const [vaultDialog, setVaultDialog] = useState(false);
  const [pendingSave, setPendingSave] = useState(false);

  // Search
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeHit, setActiveHit] = useState(-1);
  const [revealToken, setRevealToken] = useState(0);

  const fileInput = useRef<HTMLInputElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  /** Where the reader is, for keeping the place when zooming. */
  const place = useRef({ page: 1, fraction: 0 });
  const loadId = useRef(0);

  const doc = opened?.doc ?? null;
  const numPages = doc?.numPages ?? 0;

  // ---------- opening ----------

  const closeDoc = useCallback(() => {
    setOpened((old) => {
      old?.doc.destroy();
      return null;
    });
    setSizes([]);
    setOutline([]);
    setHits([]);
    setActiveHit(-1);
    setPassword(null);
  }, []);

  const openFile = useCallback(
    async (file: File, source: Source | null) => {
      const id = ++loadId.current;
      setStatus({ kind: "loading", name: file.name });
      closeDoc();
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!looksLikePdf(bytes))
          throw new OpenError(`“${file.name}” isn't a PDF.`);
        const { doc } = await openPdf(bytes, (request) => {
          if (id === loadId.current) setPassword(request);
        });
        if (id !== loadId.current) return doc.destroy();
        setPassword(null);
        const remembered = rememberedPage(doc.pdf.fingerprints[0] ?? "");
        const start = Math.min(remembered ?? 1, doc.numPages);
        place.current = { page: start, fraction: 0 };
        setSizes(doc.sizes);
        setPage(start);
        setPageInput(String(start));
        setRotation(0);
        setZoomMode("width");
        setOpened({ doc, file, source });
        setStatus({ kind: "start" });
        doc.pdf
          .getOutline()
          .then((items) => {
            if (id === loadId.current)
              setOutline((items ?? []) as unknown as OutlineItem[]);
          })
          .catch(() => {});
      } catch (e) {
        if (id !== loadId.current) return;
        setPassword(null);
        const name = (e as { name?: string })?.name;
        setStatus({
          kind: "error",
          message:
            e instanceof OpenError
              ? e.message
              : name === "PasswordException"
                ? "This PDF is locked with a password."
                : name === "InvalidPDFException"
                  ? `“${file.name}” is damaged or isn't a PDF.`
                  : `Couldn't open “${file.name}”.`,
        });
      }
    },
    [closeDoc],
  );

  const openSource = useCallback(
    async (source: Source) => {
      const id = ++loadId.current;
      setStatus({ kind: "loading" });
      try {
        if (source.kind === "vault" && !(await zkSession.restore())) {
          if (id === loadId.current) setStatus({ kind: "locked" });
          return;
        }
        const file = await readSource(source);
        if (id !== loadId.current) return;
        await openFile(file, source);
      } catch (e) {
        if (id !== loadId.current) return;
        setStatus({
          kind: "error",
          message:
            e instanceof OpenError ? e.message : "Couldn't open this file.",
        });
      }
    },
    [openFile],
  );

  /** Opens a source and puts it in the address, so a reload keeps it. */
  const goToSource = useCallback(
    (source: Source) => {
      history.replaceState(
        history.state,
        "",
        `${ROUTE_BASE}/reader${searchFor(source)}`,
      );
      void openSource(source);
    },
    [openSource],
  );

  /** A file picked or dropped: no address, so the address is cleared. */
  const openPicked = useCallback(
    (file: File) => {
      history.replaceState(history.state, "", `${ROUTE_BASE}/reader`);
      void openFile(file, null);
    },
    [openFile],
  );

  // The address's document, on load
  useEffect(() => {
    const source = sourceFromSearch(location.search);
    if (source) void openSource(source);
  }, [openSource]);

  // A vault file waits for the vault; it opens once unlocked
  const zk = useZkState();
  useEffect(() => {
    if (status.kind !== "locked" || zk.status !== "unlocked") return;
    const source = sourceFromSearch(location.search);
    if (source) void openSource(source);
  }, [status.kind, zk.status, openSource]);

  useEffect(() => () => opened?.doc.destroy(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- the vault ----------

  const unlocked = zk.status === "unlocked";
  const openedRef = useRef(opened);
  openedRef.current = opened;

  /** Shows the vault's copy of a linked PDF (and keeps it on disk). */
  const takeVaultCopy = useCallback(
    async (key: string, link: VaultLink, vaultId: string) => {
      const current = openedRef.current;
      if (!current) return;
      setVault({ kind: "busy", text: "Getting the copy from your vault…" });
      const file = await readVaultPdf(vaultId);
      if (!file) throw new Error("Couldn't read the copy in your vault.");
      const named = new File([file], current.file.name, { type: file.type });
      const doc = await vaultDoc(link.docId);
      writeLink(key, {
        ...link,
        hash: await hashOf(named),
        vaultUpdatedAt: doc?.updatedAt ?? link.vaultUpdatedAt,
        syncedAt: Date.now(),
      });
      let where = "";
      if (current.source?.kind === "file" && IS_DESKTOP) {
        const { writeFileBytes } = await import("@desk/platform/desktopFiles");
        await writeFileBytes(
          current.source.path,
          new Uint8Array(await named.arrayBuffer()),
        );
        where = ", and saved it over the file on this computer";
      }
      setToast(
        `This PDF was replaced in your vault: showing the new one${where}.`,
      );
      await openFile(named, current.source);
    },
    [openFile],
  );

  /** Sends this device's copy of a linked PDF up to the vault. */
  const sendToVault = useCallback(async (key: string, link: VaultLink) => {
    const current = openedRef.current;
    if (!current) return;
    setVault({ kind: "busy", text: "Updating your vault…" });
    const saved = await saveToVault(link.docId, current.file);
    writeLink(key, {
      ...link,
      hash: await hashOf(current.file),
      vaultUpdatedAt: saved.updatedAt,
      syncedAt: Date.now(),
    });
    setVault({ kind: "linked" });
    setToast("Updated the copy in your vault.");
  }, []);

  // Each time a PDF opens (and when the vault opens): where it stands with
  // the vault, and a linked one is brought in step
  useEffect(() => {
    if (!opened) return;
    const { source, file } = opened;
    let cancelled = false;
    (async () => {
      if (source?.kind === "vault") return setVault({ kind: "vault" });
      if (source?.kind === "drawers" && drawersVaultId(source.id))
        return setVault({ kind: "drawers" });
      const key = linkKey(source);
      const link = key ? readLinks()[key] : undefined;
      if (!key || !link) return setVault({ kind: "none" });
      if (!unlocked) return setVault({ kind: "paused" });
      const [hash, doc] = await Promise.all([
        hashOf(file),
        vaultDoc(link.docId),
      ]);
      if (cancelled || openedRef.current !== opened) return;
      switch (syncAction(link, hash, doc)) {
        case "none":
          return setVault({ kind: "linked" });
        case "missing":
          writeLink(key, null);
          setToast(
            "Its copy in your vault was deleted, so this PDF is only on this device now.",
          );
          return setVault({ kind: "none" });
        case "push":
          return sendToVault(key, link);
        case "pull":
          return takeVaultCopy(key, link, doc!.id);
        case "conflict":
          return setVault({ kind: "conflict", key, link, vaultId: doc!.id });
      }
    })().catch((e) => {
      console.error("Couldn't sync with the vault:", e);
      if (cancelled) return;
      setVault({ kind: "paused" });
      setToast(
        "Couldn't reach your vault. It syncs next time you open this PDF.",
      );
    });
    return () => {
      cancelled = true;
    };
  }, [opened, unlocked, sendToVault, takeVaultCopy]);

  /** "Save to vault": a copy goes up, linked when Reader can reopen it. */
  const saveCurrent = useCallback(async () => {
    const current = openedRef.current;
    if (!current) return;
    if (!unlocked) {
      setPendingSave(true);
      openVault(APP_NAME);
      return;
    }
    setPendingSave(false);
    try {
      setVault({ kind: "busy", text: "Saving to your vault…" });
      const docId = newDocId();
      const saved = await saveToVault(docId, current.file);
      const key = linkKey(current.source);
      if (key) {
        writeLink(key, {
          docId,
          hash: await hashOf(current.file),
          vaultUpdatedAt: saved.updatedAt,
          syncedAt: Date.now(),
        });
        setVault({ kind: "linked" });
        setToast(
          current.source?.kind === "file"
            ? `Saved to your vault. “${fileNameOf(current.source.path)}” stays in sync with it each time you open it here.`
            : "Saved to your vault. This file stays in sync with it each time you open it here.",
        );
      } else {
        // Nothing to reopen here later: from now on it's the vault's copy
        const source: Source = { kind: "vault", id: saved.id };
        history.replaceState(
          history.state,
          "",
          `${ROUTE_BASE}/reader${searchFor(source)}`,
        );
        setOpened((o) => (o ? { ...o, source } : o));
        setToast("Saved to your vault, in its Reader folder.");
      }
    } catch (e) {
      console.error("Couldn't save to the vault:", e);
      setVault({ kind: "none" });
      setToast(
        e instanceof Error && e.message
          ? `Couldn't save to your vault: ${e.message}`
          : "Couldn't save to your vault.",
      );
    }
  }, [unlocked]);

  // Saving waits for the vault when it was locked
  useEffect(() => {
    if (pendingSave && unlocked) void saveCurrent();
  }, [pendingSave, unlocked, saveCurrent]);

  const pickFile = useCallback(async () => {
    if (IS_DESKTOP) {
      const { pickFilesToOpen } = await import("@desk/platform/desktopFiles");
      const [path] = await pickFilesToOpen(
        [{ name: "PDF documents", extensions: ["pdf"] }],
        "Open PDF",
      );
      if (path) goToSource({ kind: "file", path });
      return;
    }
    fileInput.current?.click();
  }, [goToSource]);

  // Sizes of every page (they can differ), read in the background
  useEffect(() => {
    if (!doc) return;
    const abort = new AbortController();
    void readPageSizes(doc, setSizes, abort.signal);
    return () => abort.abort();
  }, [doc]);

  // Window title (and the tab's name in the Desk shell)
  useEffect(() => {
    document.title = opened
      ? `${titleOf(opened.file.name)} · ${APP_NAME}`
      : APP_NAME;
  }, [opened]);

  // ---------- layout ----------

  useEffect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r) setView({ width: r.width, height: r.height });
    });
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  const shownSizes = useMemo(
    () => sizes.map((s) => rotated(s, rotation)),
    [sizes, rotation],
  );

  const zoom = useMemo(() => {
    if (!shownSizes.length) return 1;
    if (typeof zoomMode === "number") return zoomMode;
    // Fit the widest page across; a whole page of the current one
    const widest = shownSizes.reduce((a, b) => (b.width > a.width ? b : a));
    return zoomFor(
      zoomMode,
      zoomMode === "width" ? widest : shownSizes[page - 1]!,
      view,
    );
    // The current page only matters for "page": not on every page turn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownSizes, zoomMode, view, zoomMode === "page" ? page : 0]);

  const scale = zoom * PDF_TO_CSS;
  /** Each page's top edge and height, in CSS pixels in the scroller. */
  const layout = useMemo(() => {
    const tops: number[] = [];
    const heights: number[] = [];
    let y = PAGE_MARGIN;
    for (const s of shownSizes) {
      const h = Math.floor(s.height * scale);
      tops.push(y);
      heights.push(h);
      y += h + PAGE_MARGIN;
    }
    return { tops, heights };
  }, [shownSizes, scale]);

  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const onScroll = useCallback(() => {
    const el = scroller;
    if (!el) return;
    const { tops, heights } = layoutRef.current;
    const n = pageAt(tops, el.scrollTop, el.clientHeight);
    const top = tops[n - 1] ?? 0;
    const h = heights[n - 1] || 1;
    place.current = { page: n, fraction: (el.scrollTop - top) / h };
    setPage(n);
  }, [scroller]);

  // Same place in the document after a zoom, turn or resize
  useLayoutEffect(() => {
    const el = scroller;
    if (!el || !doc) return;
    const { page: n, fraction } = place.current;
    const top = layout.tops[n - 1];
    if (top === undefined) return;
    el.scrollTop = top + fraction * (layout.heights[n - 1] ?? 0);
  }, [layout, scroller, doc]);

  useEffect(() => setPageInput(String(page)), [page]);

  // The page each document was left on, for next time
  useEffect(() => {
    if (!doc) return;
    const t = setTimeout(
      () => rememberPage(doc.pdf.fingerprints[0] ?? "", page),
      500,
    );
    return () => clearTimeout(t);
  }, [doc, page]);

  const goToPage = useCallback(
    (n: number, topPt: number | null = null) => {
      const el = scroller;
      if (!el || !numPages) return;
      const target = Math.min(numPages, Math.max(1, n));
      const { tops } = layoutRef.current;
      let y = (tops[target - 1] ?? 0) - PAGE_MARGIN / 2;
      // A spot on the page (links and contents), when it isn't turned
      const size = sizes[target - 1];
      if (topPt !== null && size && rotation === 0)
        y += Math.max(0, (size.height - topPt) * scale - PAGE_MARGIN);
      el.scrollTop = y;
      place.current = { page: target, fraction: 0 };
      setPage(target);
    },
    [scroller, numPages, sizes, rotation, scale],
  );

  const goToDestination = useCallback(
    async (dest: unknown) => {
      if (!doc) return;
      const found = await doc.destinationPage(dest);
      if (found) goToPage(found.page, found.top);
    },
    [doc, goToPage],
  );

  // ---------- zoom ----------

  const setZoom = useCallback((z: number) => setZoomMode(z), []);
  const zoomBy = useCallback(
    (dir: 1 | -1) => setZoom(dir > 0 ? zoomIn(zoom) : zoomOut(zoom)),
    [zoom, setZoom],
  );

  // Ctrl + wheel (and trackpad pinch) zooms the pages, not the window
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  useEffect(() => {
    const el = scroller;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const next = zoomRef.current * Math.exp(-e.deltaY * 0.01);
      setZoomMode(Math.round(Math.min(5, Math.max(0.25, next)) * 100) / 100);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scroller]);

  // ---------- search ----------

  useEffect(() => {
    if (!doc || !searchOpen || !query.trim()) {
      setHits([]);
      setActiveHit(-1);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      const found: Hit[] = [];
      let firstFromHere = -1;
      for (let n = 1; n <= doc.numPages && !cancelled; n++) {
        const text = await doc.text(n).catch(() => null);
        if (cancelled) return;
        if (!text) continue;
        for (const match of findInText(text.text, query)) {
          if (firstFromHere < 0 && n >= place.current.page)
            firstFromHere = found.length;
          found.push({
            page: n,
            ranges: matchPieces(text, text.pieces, match),
          });
        }
        // Show what's found so far on long documents
        if (n % 25 === 0) setHits([...found]);
      }
      if (cancelled) return;
      setHits(found);
      setSearching(false);
      const first = found.length ? Math.max(0, firstFromHere) : -1;
      setActiveHit(first);
      if (first >= 0) setRevealToken((t) => t + 1);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [doc, query, searchOpen]);

  const showHit = useCallback(
    (index: number) => {
      if (!hits.length) return;
      const i = (index + hits.length) % hits.length;
      setActiveHit(i);
      setRevealToken((t) => t + 1);
      const hit = hits[i]!;
      // A page far away isn't drawn: go there, and it shows the hit once drawn
      const { tops, heights } = layoutRef.current;
      const el = scroller;
      if (el) {
        const top = tops[hit.page - 1] ?? 0;
        const bottom = top + (heights[hit.page - 1] ?? 0);
        if (bottom < el.scrollTop || top > el.scrollTop + el.clientHeight)
          goToPage(hit.page);
      }
    },
    [hits, scroller, goToPage],
  );

  const hitsByPage = useMemo(() => {
    const map = new Map<number, { ranges: PieceRange[][]; active: number }>();
    hits.forEach((hit, i) => {
      let entry = map.get(hit.page);
      if (!entry) {
        entry = { ranges: [], active: -1 };
        map.set(hit.page, entry);
      }
      if (i === activeHit) entry.active = entry.ranges.length;
      entry.ranges.push(hit.ranges);
    });
    return map;
  }, [hits, activeHit]);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInput.current?.focus();
      searchInput.current?.select();
    });
  }, []);

  // ---------- print and download ----------

  const download = useCallback(() => {
    if (opened) void saveBlob(opened.file, opened.file.name);
  }, [opened]);

  const print = useCallback(async () => {
    if (!doc || printing) return;
    setPrinting("Getting pages ready to print…");
    try {
      await printDocument(doc, rotation, (done, total) =>
        setPrinting(`Getting pages ready to print… ${done} of ${total}`),
      );
    } catch (e) {
      console.error("Couldn't print:", e);
      setToast("Couldn't get this document ready to print.");
    } finally {
      setPrinting(null);
    }
  }, [doc, rotation, printing]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------- keys ----------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "o") {
        e.preventDefault();
        void pickFile();
        return;
      }
      if (!doc) return;
      if (mod && key === "f") {
        e.preventDefault();
        openSearch();
      } else if (mod && key === "p") {
        e.preventDefault();
        void print();
      } else if (mod && (key === "=" || key === "+")) {
        e.preventDefault();
        zoomBy(1);
      } else if (mod && key === "-") {
        e.preventDefault();
        zoomBy(-1);
      } else if (mod && key === "0") {
        e.preventDefault();
        setZoomMode("width");
      } else if (!mod && !e.altKey && !isTyping(e.target)) {
        if (e.key === "ArrowRight" || (e.key === "n" && !e.shiftKey))
          goToPage(page + 1);
        else if (e.key === "ArrowLeft" || (e.key === "p" && !e.shiftKey))
          goToPage(page - 1);
        else if (e.key === "Home") goToPage(1);
        else if (e.key === "End") goToPage(numPages);
        else return;
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, page, numPages, goToPage, openSearch, print, zoomBy, pickFile]);

  // ---------- drop ----------

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if ([...e.dataTransfer.types].includes("Files")) {
        e.preventDefault();
        setDragging(true);
      }
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null))
        setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const files = [...e.dataTransfer.files];
      const pdf =
        files.find(
          (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name),
        ) ?? files[0];
      if (pdf) openPicked(pdf);
    },
  };

  // ---------- render ----------

  const footerRight = (
    <div className="rd-status-right">
      <InstallButton appId="reader" />
      <ProductSwitcher currentProduct="reader" />
    </div>
  );

  const hidden = (
    <input
      ref={fileInput}
      type="file"
      accept="application/pdf,.pdf"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) openPicked(file);
      }}
    />
  );

  if (!opened || status.kind !== "start") {
    return (
      <div className={`rd-app${dragging ? " is-dragging" : ""}`} {...dropProps}>
        <header className="rd-toolbar">
          <h1 className="rd-brand">
            <BookOpen size={20} /> <span>{APP_NAME}</span>
          </h1>
          <div className="rd-spacer" />
          <ThemeButton />
        </header>
        <main className="rd-start">
          {status.kind === "loading" ? (
            <div className="rd-start-card" aria-busy="true">
              <Loader2 className="rd-spin" size={28} />
              <p>{status.name ? `Opening ${status.name}…` : "Opening…"}</p>
            </div>
          ) : status.kind === "locked" ? (
            <div className="rd-start-card">
              <LockKeyhole size={28} className="rd-start-icon" />
              <h2>This PDF is in your vault</h2>
              <p>Open your vault to read it. It opens here once you do.</p>
              <button
                className="rd-primary-btn"
                onClick={() => openVault(APP_NAME)}
              >
                Open vault
              </button>
            </div>
          ) : (
            <StartScreen
              error={status.kind === "error" ? status.message : null}
              onPick={() => void pickFile()}
              onVaultFile={(d) => goToSource({ kind: "vault", id: d.id })}
            />
          )}
        </main>
        <footer className="rd-status-bar">
          <span>Open a PDF, or drop one here</span>
          {footerRight}
        </footer>
        {vaultDialog && (
          <VaultDialog
            onClose={() => setVaultDialog(false)}
            onOpen={(d) => {
              setVaultDialog(false);
              goToSource({ kind: "vault", id: d.id });
            }}
          />
        )}
        {password && <PasswordDialog request={password} />}
        {hidden}
        {dragging && <div className="rd-drop-hint">Drop a PDF to read it</div>}
      </div>
    );
  }

  const zoomValue = typeof zoomMode === "number" ? String(zoomMode) : zoomMode;
  const customZoom =
    typeof zoomMode === "number" && !ZOOM_CHOICES.includes(zoomMode);
  const title = titleOf(opened.file.name);

  return (
    <div
      className={`rd-app has-doc${sidebar ? " has-sidebar" : ""}${dragging ? " is-dragging" : ""}`}
      {...dropProps}
    >
      <header className="rd-toolbar" role="toolbar" aria-label="Reader">
        <button
          className={`rd-icon-btn${sidebar ? " is-on" : ""}`}
          onClick={() => setSidebar((s) => (s ? null : "pages"))}
          title="Pages and contents"
          aria-label="Pages and contents"
          aria-pressed={!!sidebar}
        >
          <PanelLeft size={18} />
        </button>
        <button
          className="rd-icon-btn"
          onClick={() => void pickFile()}
          title="Open a PDF (Ctrl+O)"
          aria-label="Open a PDF"
        >
          <FolderOpen size={18} />
        </button>
        <button
          className="rd-icon-btn"
          onClick={() => setVaultDialog(true)}
          title="Open a PDF from your vault"
          aria-label="Open a PDF from your vault"
        >
          <Cloud size={18} />
        </button>
        <h1 className="rd-title" title={opened.file.name}>
          <FileText size={16} aria-hidden /> <span>{title}</span>
        </h1>
        <div className="rd-spacer" />

        <div className="rd-group rd-pager">
          <button
            className="rd-icon-btn"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            title="Previous page"
            aria-label="Previous page"
          >
            <ChevronUp size={18} />
          </button>
          <button
            className="rd-icon-btn"
            onClick={() => goToPage(page + 1)}
            disabled={page >= numPages}
            title="Next page"
            aria-label="Next page"
          >
            <ChevronDown size={18} />
          </button>
          <form
            className="rd-page-form"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parsePageNumber(pageInput, numPages);
              if (n) goToPage(n);
              else setPageInput(String(page));
            }}
          >
            <input
              className="rd-page-input"
              value={pageInput}
              inputMode="numeric"
              aria-label="Page number"
              onChange={(e) => setPageInput(e.target.value)}
              onFocus={(e) => e.target.select()}
              onBlur={() => setPageInput(String(page))}
            />
            <span className="rd-page-count">of {numPages}</span>
          </form>
        </div>

        <div className="rd-group rd-zoom">
          <button
            className="rd-icon-btn"
            onClick={() => zoomBy(-1)}
            title="Zoom out (Ctrl+-)"
            aria-label="Zoom out"
          >
            <ZoomOut size={18} />
          </button>
          <select
            className="rd-zoom-select"
            value={zoomValue}
            aria-label="Zoom"
            onChange={(e) => {
              const v = e.target.value;
              setZoomMode(v === "width" || v === "page" ? v : Number(v));
            }}
          >
            <option value="width">
              Fit width{zoomMode === "width" ? ` (${zoomLabel(zoom)})` : ""}
            </option>
            <option value="page">
              Fit page{zoomMode === "page" ? ` (${zoomLabel(zoom)})` : ""}
            </option>
            {customZoom && (
              <option value={zoomValue}>{zoomLabel(zoomMode as number)}</option>
            )}
            {ZOOM_CHOICES.map((z) => (
              <option key={z} value={String(z)}>
                {zoomLabel(z)}
              </option>
            ))}
          </select>
          <button
            className="rd-icon-btn"
            onClick={() => zoomBy(1)}
            title="Zoom in (Ctrl++)"
            aria-label="Zoom in"
          >
            <ZoomIn size={18} />
          </button>
        </div>

        <div className="rd-group">
          <button
            className="rd-icon-btn rd-hide-narrow"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            title="Turn pages clockwise"
            aria-label="Turn pages clockwise"
          >
            <RotateCw size={18} />
          </button>
          <button
            className={`rd-icon-btn${searchOpen ? " is-on" : ""}`}
            onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
            title="Find in document (Ctrl+F)"
            aria-label="Find in document"
            aria-pressed={searchOpen}
          >
            <Search size={18} />
          </button>
          <button
            className="rd-icon-btn rd-hide-narrow"
            onClick={() => void print()}
            disabled={!!printing}
            title="Print (Ctrl+P)"
            aria-label="Print"
          >
            <Printer size={18} />
          </button>
          <VaultButton
            state={vault}
            onSave={() => void saveCurrent()}
            onOpenVault={() => openVault(APP_NAME)}
          />
          <button
            className="rd-icon-btn"
            onClick={download}
            title="Download"
            aria-label="Download"
          >
            <Download size={18} />
          </button>
          <span className="rd-hide-narrow">
            <ThemeButton />
          </span>
        </div>
      </header>

      {vault.kind === "conflict" && (
        <div className="rd-vaultbar" role="alert">
          <TriangleAlert size={16} aria-hidden />
          <span>
            This PDF changed here and in your vault since they were last in
            step. Which one do you keep?
          </span>
          <button
            onClick={() => {
              const { key, link } = vault;
              void sendToVault(key, link).catch(() =>
                setToast("Couldn't update your vault."),
              );
            }}
          >
            This device's
          </button>
          <button
            onClick={() => {
              const { key, link, vaultId } = vault;
              void takeVaultCopy(key, link, vaultId).catch(() =>
                setToast("Couldn't get the copy from your vault."),
              );
            }}
          >
            The vault's
          </button>
        </div>
      )}

      {searchOpen && (
        <div className="rd-searchbar" role="search">
          <Search size={16} aria-hidden className="rd-search-icon" />
          <input
            ref={searchInput}
            type="search"
            value={query}
            placeholder="Find in document"
            aria-label="Find in document"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                showHit(activeHit + (e.shiftKey ? -1 : 1));
              } else if (e.key === "Escape") {
                setSearchOpen(false);
              }
            }}
          />
          <span className="rd-search-count" aria-live="polite">
            {!query.trim()
              ? ""
              : searching && !hits.length
                ? "Searching…"
                : hits.length
                  ? `${activeHit + 1} of ${hits.length}${searching ? "…" : ""}`
                  : searching
                    ? "Searching…"
                    : "Not found"}
          </span>
          <button
            className="rd-icon-btn"
            onClick={() => showHit(activeHit - 1)}
            disabled={!hits.length}
            title="Previous match (Shift+Enter)"
            aria-label="Previous match"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="rd-icon-btn"
            onClick={() => showHit(activeHit + 1)}
            disabled={!hits.length}
            title="Next match (Enter)"
            aria-label="Next match"
          >
            <ChevronRight size={18} />
          </button>
          <button
            className="rd-icon-btn"
            onClick={() => setSearchOpen(false)}
            title="Close (Esc)"
            aria-label="Close search"
          >
            <X size={18} />
          </button>
        </div>
      )}

      <div className="rd-body">
        {sidebar && (
          <aside className="rd-sidebar" aria-label="Pages and contents">
            <div className="rd-tabs" role="tablist">
              <button
                role="tab"
                aria-selected={sidebar === "pages"}
                className={sidebar === "pages" ? "is-on" : ""}
                onClick={() => setSidebar("pages")}
              >
                Pages
              </button>
              <button
                role="tab"
                aria-selected={sidebar === "outline"}
                className={sidebar === "outline" ? "is-on" : ""}
                onClick={() => setSidebar("outline")}
              >
                <ListTree size={14} aria-hidden /> Contents
              </button>
            </div>
            {sidebar === "pages" ? (
              <div className="rd-thumbs" ref={setThumbsBox}>
                {sizes.map((size, i) => (
                  <ReaderThumb
                    key={i}
                    doc={doc!}
                    pageNumber={i + 1}
                    size={size}
                    rotation={rotation}
                    root={thumbsBox}
                    current={page === i + 1}
                    onSelect={() => {
                      goToPage(i + 1);
                      if (window.innerWidth < 700) setSidebar(null);
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="rd-outline">
                {outline.length ? (
                  <OutlineList
                    items={outline}
                    depth={0}
                    onSelect={(item) => {
                      if (item.url) window.open(item.url, "_blank", "noopener");
                      else void goToDestination(item.dest);
                      if (window.innerWidth < 700) setSidebar(null);
                    }}
                  />
                ) : (
                  <p className="rd-outline-empty">
                    This PDF has no table of contents.
                  </p>
                )}
              </div>
            )}
          </aside>
        )}

        <div
          className="rd-scroll"
          ref={setScroller}
          onScroll={onScroll}
          tabIndex={-1}
        >
          <div className="rd-pages">
            {scroller &&
              sizes.map((size, i) => {
                const mine = hitsByPage.get(i + 1);
                return (
                  <ReaderPage
                    key={i}
                    doc={doc!}
                    pageNumber={i + 1}
                    size={size}
                    zoom={zoom}
                    rotation={rotation}
                    root={scroller}
                    matches={mine?.ranges ?? NO_MATCHES}
                    activeMatch={mine?.active ?? -1}
                    revealToken={revealToken}
                    onDestination={(d) => void goToDestination(d)}
                  />
                );
              })}
          </div>
        </div>
      </div>

      <footer className="rd-status-bar">
        <span>
          Page {page} of {numPages} · {zoomLabel(zoom)}
        </span>
        {footerRight}
      </footer>

      {(printing || toast) && (
        <div className="rd-toast" role="status">
          {printing ? (
            <>
              <Loader2 className="rd-spin" size={16} /> {printing}
            </>
          ) : (
            toast
          )}
        </div>
      )}
      {vaultDialog && (
        <VaultDialog
          onClose={() => setVaultDialog(false)}
          onOpen={(d) => {
            setVaultDialog(false);
            goToSource({ kind: "vault", id: d.id });
          }}
        />
      )}
      {password && <PasswordDialog request={password} />}
      {hidden}
      {dragging && <div className="rd-drop-hint">Drop a PDF to read it</div>}
    </div>
  );
}

const NO_MATCHES: PieceRange[][] = [];

function OutlineList({
  items,
  depth,
  onSelect,
}: {
  items: OutlineItem[];
  depth: number;
  onSelect: (item: OutlineItem) => void;
}) {
  return (
    <ul className="rd-outline-list" role={depth === 0 ? "tree" : "group"}>
      {items.map((item, i) => (
        <OutlineEntry key={i} item={item} depth={depth} onSelect={onSelect} />
      ))}
    </ul>
  );
}

function OutlineEntry({
  item,
  depth,
  onSelect,
}: {
  item: OutlineItem;
  depth: number;
  onSelect: (item: OutlineItem) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const children = item.items ?? [];
  return (
    <li role="treeitem" aria-expanded={children.length ? open : undefined}>
      <div className="rd-outline-row" style={{ paddingLeft: depth * 14 }}>
        {children.length ? (
          <button
            className="rd-outline-toggle"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Collapse" : "Expand"}
          >
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="rd-outline-toggle" />
        )}
        <button className="rd-outline-item" onClick={() => onSelect(item)}>
          {item.title || "Untitled"}
        </button>
      </div>
      {open && children.length > 0 && (
        <OutlineList items={children} depth={depth + 1} onSelect={onSelect} />
      )}
    </li>
  );
}

function StartScreen({
  error,
  onPick,
  onVaultFile,
}: {
  error: string | null;
  onPick: () => void;
  onVaultFile: (doc: VaultDoc) => void;
}) {
  return (
    <div className="rd-start-inner">
      <div className="rd-start-card">
        <BookOpen size={32} className="rd-start-icon" />
        <h2>Read a PDF</h2>
        <p>
          Pages, thumbnails, the table of contents and search, right here. The
          file stays on your device unless you save it to your vault.
        </p>
        {error && (
          <p className="rd-error" role="alert">
            {error}
          </p>
        )}
        <button className="rd-primary-btn" onClick={onPick}>
          <FolderOpen size={16} /> Open a PDF…
        </button>
        <p className="rd-start-hint">
          Or drop one on this window. PDFs in Drawers open here with “Open with
          Reader”.
        </p>
      </div>
      <section className="rd-vault-list" aria-label="PDFs in your vault">
        <h3>
          <Cloud size={14} aria-hidden /> In your vault
        </h3>
        <VaultList onOpen={onVaultFile} />
      </section>
    </div>
  );
}

/** The PDFs in the vault, with a filter; asks to open the vault if locked. */
function VaultList({
  onOpen,
  autoFocus,
}: {
  onOpen: (doc: VaultDoc) => void;
  autoFocus?: boolean;
}) {
  const zk = useZkState();
  const [pdfs, setPdfs] = useState<VaultDoc[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (zk.status !== "unlocked") {
      setPdfs(null);
      return;
    }
    let cancelled = false;
    setFailed(false);
    vaultPdfs()
      .then((list) => !cancelled && setPdfs(list ?? []))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [zk.status]);

  if (zk.status !== "unlocked")
    return (
      <div className="rd-vault-empty">
        <p>Open your vault to read the PDFs in it, on any device.</p>
        <button
          className="rd-secondary-btn"
          onClick={() => openVault(APP_NAME)}
        >
          Open vault
        </button>
      </div>
    );
  if (failed)
    return (
      <p className="rd-vault-empty">Couldn't list the PDFs in your vault.</p>
    );
  if (!pdfs)
    return (
      <p className="rd-vault-empty">
        <Loader2 className="rd-spin" size={16} /> Looking in your vault…
      </p>
    );
  if (!pdfs.length)
    return (
      <p className="rd-vault-empty">
        No PDFs in your vault yet. Open one here and use “Save to vault”, or add
        one in Drawers.
      </p>
    );
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? pdfs.filter((d) => d.name.toLowerCase().includes(needle))
    : pdfs;
  return (
    <>
      {pdfs.length > 6 && (
        <input
          className="rd-vault-filter"
          type="search"
          placeholder="Find a PDF"
          aria-label="Find a PDF in your vault"
          value={filter}
          autoFocus={autoFocus}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <ul>
        {shown.slice(0, 200).map((d) => (
          <li key={d.id}>
            <button onClick={() => onOpen(d)}>
              <FileText size={16} aria-hidden />
              <span className="rd-vault-name">{d.name}</span>
              {d.sharedBy && (
                <span className="rd-vault-date">from {d.sharedBy}</span>
              )}
              <span className="rd-vault-date">
                {new Date(d.updatedAt).toLocaleDateString()}
              </span>
            </button>
          </li>
        ))}
        {!shown.length && (
          <li className="rd-vault-empty">
            No PDF in your vault has that name.
          </li>
        )}
      </ul>
    </>
  );
}

/** "Open from vault", over the PDF on screen. */
function VaultDialog({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (doc: VaultDoc) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="rd-dialog-backdrop"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="rd-dialog rd-vault-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rd-vault-title"
      >
        <div className="rd-dialog-head">
          <h2 id="rd-vault-title">
            <Cloud size={18} /> Open from your vault
          </h2>
          <button
            className="rd-icon-btn"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
          >
            <X size={18} />
          </button>
        </div>
        <div className="rd-vault-list">
          <VaultList onOpen={onOpen} autoFocus />
        </div>
      </div>
    </div>
  );
}

/** Where the PDF on screen stands with the vault, and "Save to vault". */
function VaultButton({
  state,
  onSave,
  onOpenVault,
}: {
  state: VaultState;
  onSave: () => void;
  onOpenVault: () => void;
}) {
  switch (state.kind) {
    case "none":
      return (
        <button
          className="rd-icon-btn"
          onClick={onSave}
          title="Save to vault"
          aria-label="Save to vault"
        >
          <CloudUpload size={18} />
        </button>
      );
    case "busy":
      return (
        <span
          className="rd-icon-btn"
          title={state.text}
          aria-label={state.text}
        >
          <Loader2 className="rd-spin" size={18} />
        </span>
      );
    case "paused":
      return (
        <button
          className="rd-icon-btn"
          onClick={onOpenVault}
          title="Saved in your vault: syncs once your vault is open"
          aria-label="Open vault to sync"
        >
          <CloudOff size={18} />
        </button>
      );
    case "conflict":
      return (
        <span
          className="rd-icon-btn rd-vault-warn"
          title="Changed here and in your vault"
          aria-label="Changed here and in your vault"
        >
          <TriangleAlert size={18} />
        </span>
      );
    default: {
      const title =
        state.kind === "vault"
          ? "In your vault"
          : state.kind === "drawers"
            ? "In your vault: Drawers keeps it in sync"
            : "In your vault, and in sync with it";
      return (
        <span
          className="rd-icon-btn rd-vault-ok"
          title={title}
          aria-label={title}
          role="img"
        >
          <CloudCheck size={18} />
        </span>
      );
    }
  }
}

function PasswordDialog({ request }: { request: PasswordRequest }) {
  const [value, setValue] = useState("");
  return (
    <div className="rd-dialog-backdrop">
      <form
        className="rd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rd-password-title"
        onSubmit={(e) => {
          e.preventDefault();
          if (value) request.submit(value);
        }}
      >
        <h2 id="rd-password-title">
          <LockKeyhole size={18} /> This PDF is locked
        </h2>
        <p>
          {request.wrong
            ? "That password isn't right. Try again."
            : "Enter its password to read it."}
        </p>
        <input
          type="password"
          autoFocus
          value={value}
          aria-label="Password"
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="rd-dialog-actions">
          <button type="button" onClick={request.cancel}>
            Cancel
          </button>
          <button type="submit" className="rd-primary-btn" disabled={!value}>
            Open
          </button>
        </div>
      </form>
    </div>
  );
}
