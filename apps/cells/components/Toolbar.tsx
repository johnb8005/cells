import React, { useState, useRef, useEffect } from "react";
import { LivePeople } from "../live/LivePeople";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { storage } from "../engine/storage";
import { featureFlags } from "../engine/features";
import {
  exportToXlsx,
  importFromXlsx,
  exportToCsv,
  importFromCsv,
} from "../engine/xlsx";
import { templates, Template } from "../templates";
import { formulaEngine } from "../engine/formulas";
import { localeStore } from "../engine/localeStore";
import { formatSerial, toSerial } from "../engine/dates";
import {
  BarChart2,
  Moon,
  Sun,
  Cloud,
  FileSpreadsheet,
  Funnel,
  Sigma,
  ChevronDown,
  TableCellsMerge,
  WrapText,
  Link2,
  Printer,
} from "lucide-react";
import { PRINT_SHORTCUT, printDialog } from "./PrintDialog";
import { AUTO_FUNCTIONS, type AutoFunction } from "../engine/autoSum";

const AUTOSUM_SHORTCUT =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC")
    ? "⇧⌘T"
    : "Alt+=";
import { LINK_SHORTCUT, linkDialog } from "./CellLink";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { isMergedRange, setWrap, unmergeCells } from "../engine/mergeOps";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { DesktopFileMenu } from "./DesktopFileMenu";
import {
  DataMenu,
  EditMenu,
  FormatMenu,
  MergeMenu,
  confirmMerge,
  FILTER_SHORTCUT,
  ViewMenu,
  toggleFilter,
} from "./SheetMenus";

const styles = {
  toolbar: {
    display: "flex",
    flexDirection: "column",
    background: "var(--toolbar-bg)",
    borderBottom: "1px solid var(--toolbar-border)",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: "13px",
    flexShrink: 0,
  } as React.CSSProperties,
  sep: {
    width: "1px",
    height: "24px",
    background: "var(--border-primary)",
    margin: "0 8px",
  } as React.CSSProperties,
  button: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "32px",
    height: "32px",
    padding: "0 8px",
    border: "none",
    background: "transparent",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "14px",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  formatBtn: {
    width: "32px",
    padding: 0,
    fontSize: "15px",
    fontWeight: 400,
  } as React.CSSProperties,
  btnGroup: {
    display: "flex",
    alignItems: "center",
    background: "var(--bg-tertiary)",
    borderRadius: "4px",
    padding: "2px",
    gap: "2px",
  } as React.CSSProperties,
  colorBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "6px 10px",
    background: "transparent",
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "13px",
    color: "var(--text-primary)",
    position: "relative" as const,
  } as React.CSSProperties,
  colorInput: {
    position: "absolute" as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0,
    cursor: "pointer",
    width: "100%",
    height: "100%",
  } as React.CSSProperties,
  colorSwatch: {
    width: "16px",
    height: "16px",
    borderRadius: "3px",
    border: "1px solid var(--border-primary)",
    flexShrink: 0,
  } as React.CSSProperties,
  menuContainer: {
    position: "relative" as const,
  } as React.CSSProperties,
  menuButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "6px 12px",
    border: "none",
    background: "transparent",
    borderRadius: "4px",
    cursor: "pointer",
    fontSize: "13px",
    color: "var(--text-primary)",
    fontWeight: 500,
  } as React.CSSProperties,
  menuDropdown: {
    position: "absolute" as const,
    top: "100%",
    left: 0,
    marginTop: "4px",
    background: "var(--surface-elevated)",
    borderRadius: "8px",
    boxShadow: "var(--shadow-lg)",
    border: "1px solid var(--border-primary)",
    minWidth: "200px",
    padding: "8px 0",
    zIndex: 1000,
  } as React.CSSProperties,
  menuItem: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    padding: "8px 16px",
    border: "none",
    background: "transparent",
    width: "100%",
    textAlign: "left" as const,
    cursor: "pointer",
    fontSize: "13px",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  menuItemShortcut: {
    marginLeft: "auto",
    color: "var(--text-secondary)",
    fontSize: "12px",
  } as React.CSSProperties,
  menuDivider: {
    height: "1px",
    background: "var(--border-primary)",
    margin: "8px 0",
  } as React.CSSProperties,
};

interface ToolbarProps {
  onToggleSidebar: () => void;
  sidebarOpen: boolean;
  onOpenCharts?: () => void;
  /** AutoSum (Σ): Sum, Average, Count, Max or Min of the cells above */
  onAutoSum?: (fn: AutoFunction) => void;
  onToggleCloud?: () => void;
  cloudOpen?: boolean;
}

// Example values shown next to each number format (now, as a serial number)
const exampleSerial = () =>
  toSerial(
    new Date().getFullYear(),
    new Date().getMonth() + 1,
    new Date().getDate(),
    new Date().getHours(),
    new Date().getMinutes(),
  );

const NUMBER_FORMATS: {
  value: string;
  label: string;
  example: () => string;
}[] = [
  { value: "", label: "Automatic", example: () => "1234.5" },
  {
    value: "decimal:2",
    label: "Number",
    example: () => localeStore.formatNumber(1234.5, { decimals: 2 }),
  },
  {
    value: "currency",
    label: "Currency",
    example: () => localeStore.formatCurrency(1234.5),
  },
  {
    value: "percent",
    label: "Percent",
    example: () => localeStore.formatPercent(10, { decimals: 2 }),
  },
  {
    value: "date",
    label: "Date",
    example: () =>
      formatSerial(exampleSerial(), "date", localeStore.getLocale()),
  },
  {
    value: "time",
    label: "Time",
    example: () =>
      formatSerial(exampleSerial(), "time", localeStore.getLocale()),
  },
  {
    value: "datetime",
    label: "Date time",
    example: () =>
      formatSerial(exampleSerial(), "datetime", localeStore.getLocale()),
  },
];

function numberFormatLabel(numberFormat?: string): string {
  if (!numberFormat) return "123";
  if (numberFormat.startsWith("decimal")) return "Number";
  return NUMBER_FORMATS.find((f) => f.value === numberFormat)?.label ?? "123";
}

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 36, 48, 72];
const FONT_FAMILIES = [
  {
    value: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    label: "System Default",
  },
  { value: "Arial, sans-serif", label: "Arial" },
  { value: "Helvetica, sans-serif", label: "Helvetica" },
  { value: '"Times New Roman", Times, serif', label: "Times New Roman" },
  { value: "Georgia, serif", label: "Georgia" },
  { value: '"Courier New", Courier, monospace', label: "Courier New" },
  { value: "Verdana, sans-serif", label: "Verdana" },
  { value: '"Trebuchet MS", sans-serif', label: "Trebuchet MS" },
  { value: '"Comic Sans MS", cursive', label: "Comic Sans MS" },
  { value: "Impact, sans-serif", label: "Impact" },
];

export function Toolbar({
  onToggleSidebar,
  sidebarOpen,
  onOpenCharts,
  onAutoSum,
  onToggleCloud,
  cloudOpen,
}: ToolbarProps) {
  const [textColor, setTextColor] = useState("#000000");
  const [bgColor, setBgColor] = useState("#ffff00");
  const [borderColor, setBorderColor] = useState("#000000");
  const [hoveredBtn, setHoveredBtn] = useState<string | null>(null);
  const [hoveredMenuItem, setHoveredMenuItem] = useState<string | null>(null);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [borderMenuOpen, setBorderMenuOpen] = useState(false);
  const [sumMenuOpen, setSumMenuOpen] = useState(false);
  const sumMenuRef = useRef<HTMLDivElement>(null);
  const [templatesMenuOpen, setTemplatesMenuOpen] = useState(false);
  const [fontSizeMenuOpen, setFontSizeMenuOpen] = useState(false);
  const [numberFormatMenuOpen, setNumberFormatMenuOpen] = useState(false);
  const [fontFamilyMenuOpen, setFontFamilyMenuOpen] = useState(false);
  const [biEnabled, setBiEnabled] = useState(featureFlags.isBIEnabled());
  const { isDark, toggleTheme } = useTheme();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const borderMenuRef = useRef<HTMLDivElement>(null);
  const templatesMenuRef = useRef<HTMLDivElement>(null);
  const fontSizeMenuRef = useRef<HTMLDivElement>(null);
  const numberFormatMenuRef = useRef<HTMLDivElement>(null);
  const fontFamilyMenuRef = useRef<HTMLDivElement>(null);

  // Subscribe to feature flag changes
  useEffect(() => {
    return featureFlags.subscribe(() => {
      setBiEnabled(featureFlags.isBIEnabled());
    });
  }, []);

  // Re-render when the selection or its formatting changes, so the
  // B/I/U and alignment buttons reflect the active cell
  const [, forceUpdate] = useState({});
  useEffect(() => {
    const unsubSelection = selection.subscribe(() => forceUpdate({}));
    const unsubStore = store.subscribe(() => forceUpdate({}));
    return () => {
      unsubSelection();
      unsubStore();
    };
  }, []);

  // Close menus when clicking outside (using mouseup to avoid race with button onClick)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
      if (
        borderMenuRef.current &&
        !borderMenuRef.current.contains(e.target as Node)
      ) {
        setBorderMenuOpen(false);
      }
      if (
        sumMenuRef.current &&
        !sumMenuRef.current.contains(e.target as Node)
      ) {
        setSumMenuOpen(false);
      }
      if (
        templatesMenuRef.current &&
        !templatesMenuRef.current.contains(e.target as Node)
      ) {
        setTemplatesMenuOpen(false);
      }
      if (
        fontSizeMenuRef.current &&
        !fontSizeMenuRef.current.contains(e.target as Node)
      ) {
        setFontSizeMenuOpen(false);
      }
      if (
        numberFormatMenuRef.current &&
        !numberFormatMenuRef.current.contains(e.target as Node)
      ) {
        setNumberFormatMenuOpen(false);
      }
      if (
        fontFamilyMenuRef.current &&
        !fontFamilyMenuRef.current.contains(e.target as Node)
      ) {
        setFontFamilyMenuOpen(false);
      }
    };
    document.addEventListener("mouseup", handleClickOutside);
    return () => document.removeEventListener("mouseup", handleClickOutside);
  }, []);

  const handleNewWorkbook = () => {
    // Generate a new UUID and open in new window
    const newId = crypto.randomUUID();
    const newUrl = `${window.location.pathname}?id=${newId}`;
    window.open(newUrl, "_blank");
    setFileMenuOpen(false);
  };

  const handleLoadTemplate = (template: Template) => {
    store.loadTemplate(template);
    formulaEngine.loadWorkbook();
    setTemplatesMenuOpen(false);
  };

  const handleExportXlsx = () => {
    exportToXlsx("cells-export.xlsx");
    setFileMenuOpen(false);
  };

  const handleExportCsv = () => {
    exportToCsv("cells-export.csv");
    setFileMenuOpen(false);
  };

  const handleImportXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await importFromXlsx(file);
      e.target.value = "";
    }
    setFileMenuOpen(false);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await importFromCsv(file);
      e.target.value = "";
    }
    setFileMenuOpen(false);
  };

  const applyFormat = (format: Record<string, any>) => {
    const range = selection.getEffectiveRange();
    store.setRangeFormat(range, format);
  };

  const applyBorder = (type: string) => {
    const color = borderColor;
    switch (type) {
      case "all":
        applyFormat({
          borderTop: color,
          borderBottom: color,
          borderLeft: color,
          borderRight: color,
        });
        break;
      case "outer":
        // Apply outer borders to selection range
        const range = selection.getEffectiveRange();
        const minRow = Math.min(range.start.row, range.end.row);
        const maxRow = Math.max(range.start.row, range.end.row);
        const minCol = Math.min(range.start.col, range.end.col);
        const maxCol = Math.max(range.start.col, range.end.col);
        for (let r = minRow; r <= maxRow; r++) {
          for (let c = minCol; c <= maxCol; c++) {
            const fmt: Record<string, string> = {};
            if (r === minRow) fmt.borderTop = color;
            if (r === maxRow) fmt.borderBottom = color;
            if (c === minCol) fmt.borderLeft = color;
            if (c === maxCol) fmt.borderRight = color;
            if (Object.keys(fmt).length > 0) {
              store.setCellFormat(r, c, fmt);
            }
          }
        }
        break;
      case "none":
        applyFormat({
          borderTop: undefined,
          borderBottom: undefined,
          borderLeft: undefined,
          borderRight: undefined,
        });
        break;
      case "bottom":
        applyFormat({ borderBottom: color });
        break;
      case "top":
        applyFormat({ borderTop: color });
        break;
      case "left":
        applyFormat({ borderLeft: color });
        break;
      case "right":
        applyFormat({ borderRight: color });
        break;
    }
    setBorderMenuOpen(false);
  };

  const getCell = () =>
    store.getCell(selection.getActiveCell().row, selection.getActiveCell().col);

  const activeFormat = getCell()?.format;
  const selectionMerged = isMergedRange(selection.getEffectiveRange());

  const btnStyle = (id: string, active = false): React.CSSProperties => ({
    ...styles.button,
    background: active
      ? "var(--toolbar-button-active)"
      : hoveredBtn === id
        ? "var(--toolbar-button-hover)"
        : "transparent",
    color: active ? "var(--accent-primary)" : styles.button.color,
  });

  const formatBtnStyle = (id: string, active = false): React.CSSProperties => ({
    ...btnStyle(id, active),
    ...styles.formatBtn,
  });

  return (
    <div style={styles.toolbar}>
      <div className="cells-appbar">
        <a
          className="cells-home-link"
          href={`${BASE_PATH}/`}
          title="Back to Desk home"
        >
          <span className="cells-home-icon">
            <FileSpreadsheet size={16} />
          </span>
          <span className="cells-home-name">Cells</span>
        </a>

        {/* File Menu */}
        <div style={styles.menuContainer} ref={menuRef}>
          <button
            style={{
              ...styles.menuButton,
              background:
                fileMenuOpen || hoveredBtn === "fileMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
            }}
            onMouseEnter={() => setHoveredBtn("fileMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setFileMenuOpen(!fileMenuOpen)}
          >
            File
            <svg
              className="tb-menu-caret"
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>
          {fileMenuOpen && IS_DESKTOP && (
            <div style={{ ...styles.menuDropdown, minWidth: "260px" }}>
              <DesktopFileMenu
                onDone={() => setFileMenuOpen(false)}
                itemStyle={styles.menuItem}
                dividerStyle={styles.menuDivider}
                shortcutStyle={styles.menuItemShortcut}
              />
            </div>
          )}
          {fileMenuOpen && !IS_DESKTOP && (
            <div style={styles.menuDropdown}>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "new"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("new")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={handleNewWorkbook}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 14h-3v3h-2v-3H8v-2h3v-3h2v3h3v2zm-3-7V3.5L18.5 9H13z" />
                </svg>
                New Workbook
              </button>
              <div style={styles.menuDivider} />
              <label
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "importXlsx"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("importXlsx")}
                onMouseLeave={() => setHoveredMenuItem(null)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z" />
                </svg>
                Import XLSX
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  style={{ display: "none" }}
                  onChange={handleImportXlsx}
                />
              </label>
              <label
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "importCsv"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("importCsv")}
                onMouseLeave={() => setHoveredMenuItem(null)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z" />
                </svg>
                Import CSV
                <input
                  type="file"
                  accept=".csv"
                  style={{ display: "none" }}
                  onChange={handleImportCsv}
                />
              </label>
              <div style={styles.menuDivider} />
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "exportXlsx"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("exportXlsx")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={handleExportXlsx}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                </svg>
                Export XLSX
              </button>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "exportCsv"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("exportCsv")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={handleExportCsv}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                </svg>
                Export CSV
              </button>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "print"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("print")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => {
                  setFileMenuOpen(false);
                  printDialog.show();
                }}
              >
                <Printer size={18} />
                Print…
                <span
                  style={{ marginLeft: "auto", opacity: 0.6, fontSize: 12 }}
                >
                  {PRINT_SHORTCUT}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Templates Menu */}
        <div style={styles.menuContainer} ref={templatesMenuRef}>
          <button
            style={{
              ...styles.menuButton,
              background:
                templatesMenuOpen || hoveredBtn === "templatesMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
            }}
            onMouseEnter={() => setHoveredBtn("templatesMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setTemplatesMenuOpen(!templatesMenuOpen)}
          >
            Templates
            <svg
              className="tb-menu-caret"
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>
          {templatesMenuOpen && (
            <div style={styles.menuDropdown}>
              {templates.map((template) => (
                <button
                  key={template.id}
                  style={{
                    ...styles.menuItem,
                    background:
                      hoveredMenuItem === `template-${template.id}`
                        ? "var(--bg-hover)"
                        : "transparent",
                  }}
                  onMouseEnter={() =>
                    setHoveredMenuItem(`template-${template.id}`)
                  }
                  onMouseLeave={() => setHoveredMenuItem(null)}
                  onClick={() => handleLoadTemplate(template)}
                >
                  <span style={{ fontSize: "18px" }}>{template.icon}</span>
                  <div>
                    <div style={{ fontWeight: 500 }}>{template.name}</div>
                    <div
                      style={{
                        fontSize: "11px",
                        color: "#666",
                        marginTop: "2px",
                      }}
                    >
                      {template.description}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <EditMenu />
        <ViewMenu />
        <FormatMenu />
        <DataMenu />

        <div style={{ flex: 1 }} />

        {/* AI Sidebar Toggle */}
        <button
          style={{
            ...styles.button,
            background: sidebarOpen
              ? "linear-gradient(135deg, #667eea 0%, #764ba2 100%)"
              : hoveredBtn === "aiToggle"
                ? "var(--toolbar-button-hover)"
                : "transparent",
            color: sidebarOpen ? "#fff" : "var(--text-primary)",
            gap: "6px",
            paddingLeft: "10px",
            paddingRight: "12px",
            fontWeight: 500,
            fontSize: "13px",
          }}
          onMouseEnter={() => setHoveredBtn("aiToggle")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={onToggleSidebar}
          title="Toggle AI Assistant"
          aria-pressed={sidebarOpen}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" />
          </svg>
          <span className="tb-label">AI</span>
        </button>

        {/* Cloud Storage Toggle */}
        <LivePeople />
        <button
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
            padding: "6px 14px",
            border: cloudOpen ? "none" : "1px solid var(--border-primary)",
            background: cloudOpen
              ? "linear-gradient(135deg, #217346 0%, #1a5c38 100%)"
              : hoveredBtn === "cloud"
                ? "var(--bg-hover)"
                : "var(--bg-primary)",
            color: cloudOpen ? "#fff" : "var(--text-primary)",
            borderRadius: "20px",
            cursor: "pointer",
            fontWeight: 500,
            fontSize: "13px",
            transition: "all 0.15s ease",
            boxShadow: cloudOpen ? "0 2px 8px rgba(33, 115, 70, 0.3)" : "none",
          }}
          onMouseEnter={() => setHoveredBtn("cloud")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={onToggleCloud}
          title="Cloud Storage"
        >
          <Cloud size={16} />
          <span className="tb-label">Cloud</span>
        </button>

        <span style={styles.sep} />

        {/* Theme Toggle */}
        <button
          style={{
            ...styles.button,
            background:
              hoveredBtn === "theme"
                ? "var(--toolbar-button-hover)"
                : "transparent",
            color: "var(--text-primary)",
          }}
          onMouseEnter={() => setHoveredBtn("theme")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={toggleTheme}
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>

      <div className="cells-formatbar" role="toolbar" aria-label="Formatting">
        <button
          style={btnStyle("undo")}
          onMouseEnter={() => setHoveredBtn("undo")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => history.undo()}
          title="Undo (Ctrl+Z)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z" />
          </svg>
        </button>
        <button
          style={btnStyle("redo")}
          onMouseEnter={() => setHoveredBtn("redo")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => history.redo()}
          title="Redo (Ctrl+Y)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z" />
          </svg>
        </button>

        <span style={styles.sep} />

        <button
          style={formatBtnStyle("bold", !!activeFormat?.bold)}
          onMouseEnter={() => setHoveredBtn("bold")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => applyFormat({ bold: !getCell()?.format?.bold })}
          title="Bold (Ctrl+B)"
          aria-pressed={!!activeFormat?.bold}
        >
          <strong>B</strong>
        </button>
        <button
          style={formatBtnStyle("italic", !!activeFormat?.italic)}
          onMouseEnter={() => setHoveredBtn("italic")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => applyFormat({ italic: !getCell()?.format?.italic })}
          title="Italic (Ctrl+I)"
          aria-pressed={!!activeFormat?.italic}
        >
          <em style={{ fontFamily: "Georgia, serif" }}>I</em>
        </button>
        <button
          style={formatBtnStyle("underline", !!activeFormat?.underline)}
          onMouseEnter={() => setHoveredBtn("underline")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() =>
            applyFormat({ underline: !getCell()?.format?.underline })
          }
          title="Underline (Ctrl+U)"
          aria-pressed={!!activeFormat?.underline}
        >
          <span style={{ textDecoration: "underline" }}>U</span>
        </button>

        <span style={styles.sep} />

        <div style={styles.btnGroup}>
          <button
            style={btnStyle("alignL", activeFormat?.horizontalAlign === "left")}
            onMouseEnter={() => setHoveredBtn("alignL")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ horizontalAlign: "left" })}
            title="Align Left"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z" />
            </svg>
          </button>
          <button
            style={btnStyle(
              "alignC",
              activeFormat?.horizontalAlign === "center",
            )}
            onMouseEnter={() => setHoveredBtn("alignC")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ horizontalAlign: "center" })}
            title="Align Center"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z" />
            </svg>
          </button>
          <button
            style={btnStyle(
              "alignR",
              activeFormat?.horizontalAlign === "right",
            )}
            onMouseEnter={() => setHoveredBtn("alignR")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ horizontalAlign: "right" })}
            title="Align Right"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z" />
            </svg>
          </button>
        </div>

        {/* Vertical Alignment */}
        <div style={styles.btnGroup} className="tb-optional">
          <button
            style={btnStyle("alignTop", activeFormat?.verticalAlign === "top")}
            onMouseEnter={() => setHoveredBtn("alignTop")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ verticalAlign: "top" })}
            title="Align Top"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 11h3v10h2V11h3l-4-4-4 4zM4 3v2h16V3H4z" />
            </svg>
          </button>
          <button
            style={btnStyle(
              "alignMiddle",
              activeFormat?.verticalAlign === "middle",
            )}
            onMouseEnter={() => setHoveredBtn("alignMiddle")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ verticalAlign: "middle" })}
            title="Align Middle"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 19h3v4h2v-4h3l-4-4-4 4zm8-14h-3V1h-2v4H8l4 4 4-4zM4 11v2h16v-2H4z" />
            </svg>
          </button>
          <button
            style={btnStyle(
              "alignBottom",
              activeFormat?.verticalAlign === "bottom",
            )}
            onMouseEnter={() => setHoveredBtn("alignBottom")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => applyFormat({ verticalAlign: "bottom" })}
            title="Align Bottom"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16 13h-3V3h-2v10H8l4 4 4-4zM4 19v2h16v-2H4z" />
            </svg>
          </button>
        </div>

        {/* Wrap text and merge cells */}
        <div style={styles.btnGroup} className="tb-optional">
          <button
            style={btnStyle("wrap", !!activeFormat?.wrap)}
            onMouseEnter={() => setHoveredBtn("wrap")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() =>
              setWrap(selection.getEffectiveRange(), !activeFormat?.wrap)
            }
            title="Wrap text"
            aria-pressed={!!activeFormat?.wrap}
          >
            <WrapText size={18} />
          </button>
          <button
            style={btnStyle("link", !!activeFormat?.link)}
            onMouseEnter={() => setHoveredBtn("link")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => {
              const cell = selection.getActiveCell();
              linkDialog.open(cell.row, cell.col);
            }}
            title={`Insert link (${LINK_SHORTCUT})`}
            aria-pressed={!!activeFormat?.link}
          >
            <Link2 size={18} />
          </button>
          <button
            style={btnStyle("merge", selectionMerged)}
            onMouseEnter={() => setHoveredBtn("merge")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() =>
              selectionMerged
                ? unmergeCells(selection.getEffectiveRange())
                : confirmMerge("all")
            }
            title={selectionMerged ? "Unmerge cells" : "Merge cells"}
            aria-pressed={selectionMerged}
          >
            <TableCellsMerge size={18} />
          </button>
          <MergeMenu />
        </div>

        <span style={styles.sep} />

        {/* Font Size Menu */}
        <div style={styles.menuContainer} ref={fontSizeMenuRef}>
          <button
            style={{
              ...styles.menuButton,
              background:
                fontSizeMenuOpen || hoveredBtn === "fontSizeMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
              minWidth: "50px",
            }}
            onMouseEnter={() => setHoveredBtn("fontSizeMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setFontSizeMenuOpen(!fontSizeMenuOpen)}
            title="Font Size"
          >
            {getCell()?.format?.fontSize || 13}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>
          {fontSizeMenuOpen && (
            <div
              style={{
                ...styles.menuDropdown,
                maxHeight: "300px",
                overflowY: "auto",
              }}
            >
              {FONT_SIZES.map((size) => (
                <button
                  key={size}
                  style={{
                    ...styles.menuItem,
                    background:
                      hoveredMenuItem === `fontSize-${size}`
                        ? "var(--bg-hover)"
                        : "transparent",
                    fontWeight:
                      getCell()?.format?.fontSize === size ? 600 : 400,
                  }}
                  onMouseEnter={() => setHoveredMenuItem(`fontSize-${size}`)}
                  onMouseLeave={() => setHoveredMenuItem(null)}
                  onClick={() => {
                    applyFormat({ fontSize: size });
                    setFontSizeMenuOpen(false);
                  }}
                >
                  {size}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Font Family Menu */}
        <div
          style={styles.menuContainer}
          ref={fontFamilyMenuRef}
          className="tb-optional"
        >
          <button
            style={{
              ...styles.menuButton,
              background:
                fontFamilyMenuOpen || hoveredBtn === "fontFamilyMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
              maxWidth: "120px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            onMouseEnter={() => setHoveredBtn("fontFamilyMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setFontFamilyMenuOpen(!fontFamilyMenuOpen)}
            title="Font Family"
          >
            {FONT_FAMILIES.find(
              (f) => f.value === getCell()?.format?.fontFamily,
            )?.label || "Arial"}
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="currentColor"
              style={{ flexShrink: 0 }}
            >
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>
          {fontFamilyMenuOpen && (
            <div style={{ ...styles.menuDropdown, minWidth: "180px" }}>
              {FONT_FAMILIES.map((font) => (
                <button
                  key={font.value}
                  style={{
                    ...styles.menuItem,
                    background:
                      hoveredMenuItem === `fontFamily-${font.label}`
                        ? "var(--bg-hover)"
                        : "transparent",
                    fontFamily: font.value,
                    fontWeight:
                      getCell()?.format?.fontFamily === font.value ? 600 : 400,
                  }}
                  onMouseEnter={() =>
                    setHoveredMenuItem(`fontFamily-${font.label}`)
                  }
                  onMouseLeave={() => setHoveredMenuItem(null)}
                  onClick={() => {
                    applyFormat({ fontFamily: font.value });
                    setFontFamilyMenuOpen(false);
                  }}
                >
                  {font.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Border Menu */}
        <div style={styles.menuContainer} ref={borderMenuRef}>
          <button
            style={{
              ...styles.button,
              background:
                borderMenuOpen || hoveredBtn === "borderMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
            }}
            onMouseEnter={() => setHoveredBtn("borderMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setBorderMenuOpen(!borderMenuOpen)}
            title="Borders"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M3 3v18h18V3H3zm16 16H5V5h14v14z" />
              <path d="M7 7h10v2H7zM7 11h10v2H7zM7 15h10v2H7z" opacity="0.5" />
            </svg>
          </button>
          {borderMenuOpen && (
            <div style={styles.menuDropdown}>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderAll"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderAll")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => applyBorder("all")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 3v18h18V3H3zm2 2h6v6H5V5zm8 0h6v6h-6V5zm-8 8h6v6H5v-6zm8 0h6v6h-6v-6z" />
                </svg>
                All borders
              </button>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderOuter"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderOuter")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => applyBorder("outer")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 3v18h18V3H3zm16 16H5V5h14v14z" />
                </svg>
                Outside borders
              </button>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderNone"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderNone")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => applyBorder("none")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 3v18h18V3H3zm16 16H5V5h14v14z" opacity="0.3" />
                </svg>
                No borders
              </button>
              <div style={styles.menuDivider} />
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderBottom"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderBottom")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => applyBorder("bottom")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 3v18h18V3H3zm16 14H5V5h14v12zM5 19h14v2H5z" />
                </svg>
                Bottom border
              </button>
              <button
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderTop"
                      ? "var(--bg-hover)"
                      : "transparent",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderTop")}
                onMouseLeave={() => setHoveredMenuItem(null)}
                onClick={() => applyBorder("top")}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 3h18v2H3zM3 7v14h18V7H3zm16 12H5V9h14v10z" />
                </svg>
                Top border
              </button>
              <div style={styles.menuDivider} />
              <label
                style={{
                  ...styles.menuItem,
                  background:
                    hoveredMenuItem === "borderColor"
                      ? "var(--bg-hover)"
                      : "transparent",
                  position: "relative",
                  cursor: "pointer",
                }}
                onMouseEnter={() => setHoveredMenuItem("borderColor")}
                onMouseLeave={() => setHoveredMenuItem(null)}
              >
                <span
                  style={{
                    ...styles.colorSwatch,
                    background: borderColor,
                    width: "18px",
                    height: "18px",
                  }}
                />
                Border color
                <input
                  type="color"
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    opacity: 0,
                    cursor: "pointer",
                  }}
                  value={borderColor}
                  onChange={(e) => setBorderColor(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        <span style={styles.sep} />

        {/* Number format menu (Automatic, Number, Currency, Date, Time...) */}
        <div style={styles.menuContainer} ref={numberFormatMenuRef}>
          <button
            style={{
              ...styles.menuButton,
              background:
                numberFormatMenuOpen || hoveredBtn === "numberFormatMenu"
                  ? "var(--toolbar-button-hover)"
                  : "transparent",
            }}
            onMouseEnter={() => setHoveredBtn("numberFormatMenu")}
            onMouseLeave={() => setHoveredBtn(null)}
            onClick={() => setNumberFormatMenuOpen(!numberFormatMenuOpen)}
            title="Number format"
            aria-haspopup="menu"
            aria-expanded={numberFormatMenuOpen}
          >
            {numberFormatLabel(activeFormat?.numberFormat)}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 10l5 5 5-5z" />
            </svg>
          </button>
          {numberFormatMenuOpen && (
            <div
              style={{ ...styles.menuDropdown, minWidth: "260px" }}
              role="menu"
            >
              {NUMBER_FORMATS.map((option, i) => {
                const selected =
                  (activeFormat?.numberFormat ?? "") === option.value;
                return (
                  <React.Fragment key={option.label}>
                    {(i === 1 || i === 4) && <div style={styles.menuDivider} />}
                    <button
                      role="menuitemradio"
                      aria-checked={selected}
                      style={{
                        ...styles.menuItem,
                        background:
                          hoveredMenuItem === `numfmt-${option.label}`
                            ? "var(--bg-hover)"
                            : "transparent",
                        fontWeight: selected ? 600 : 400,
                      }}
                      onMouseEnter={() =>
                        setHoveredMenuItem(`numfmt-${option.label}`)
                      }
                      onMouseLeave={() => setHoveredMenuItem(null)}
                      onClick={() => {
                        applyFormat({
                          numberFormat: option.value || undefined,
                        });
                        setNumberFormatMenuOpen(false);
                      }}
                    >
                      {option.label}
                      <span style={styles.menuItemShortcut}>
                        {option.example()}
                      </span>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Number formatting */}
        <button
          style={formatBtnStyle(
            "currency",
            activeFormat?.numberFormat === "currency",
          )}
          onMouseEnter={() => setHoveredBtn("currency")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => applyFormat({ numberFormat: "currency" })}
          title={`Format as Currency (${localeStore.getCurrency()})`}
        >
          <span style={{ fontSize: "14px", fontWeight: 500 }}>
            {new Intl.NumberFormat(localeStore.getLocale(), {
              style: "currency",
              currency: localeStore.getCurrency(),
            })
              .formatToParts(0)
              .find((p) => p.type === "currency")?.value || "$"}
          </span>
        </button>
        <button
          style={formatBtnStyle(
            "percent",
            activeFormat?.numberFormat === "percent",
          )}
          onMouseEnter={() => setHoveredBtn("percent")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => applyFormat({ numberFormat: "percent" })}
          title="Format as Percentage"
        >
          <span style={{ fontSize: "13px" }}>%</span>
        </button>
        <button
          style={formatBtnStyle("decimalInc")}
          className="tb-optional"
          onMouseEnter={() => setHoveredBtn("decimalInc")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => {
            const cell = getCell();
            const currentFormat = cell?.format?.numberFormat || "";
            const currentDecimals = currentFormat.startsWith("decimal:")
              ? parseInt(currentFormat.split(":")[1], 10)
              : 2;
            applyFormat({
              numberFormat: `decimal:${Math.min(10, currentDecimals + 1)}`,
            });
          }}
          title="Increase Decimal Places"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <text x="3" y="16" fontSize="12" fontWeight="500">
              .0
            </text>
            <text x="14" y="12" fontSize="10" fontWeight="bold">
              +
            </text>
          </svg>
        </button>
        <button
          style={formatBtnStyle("decimalDec")}
          className="tb-optional"
          onMouseEnter={() => setHoveredBtn("decimalDec")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={() => {
            const cell = getCell();
            const currentFormat = cell?.format?.numberFormat || "";
            const currentDecimals = currentFormat.startsWith("decimal:")
              ? parseInt(currentFormat.split(":")[1], 10)
              : 2;
            applyFormat({
              numberFormat: `decimal:${Math.max(0, currentDecimals - 1)}`,
            });
          }}
          title="Decrease Decimal Places"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <text x="3" y="16" fontSize="12" fontWeight="500">
              .0
            </text>
            <text x="14" y="12" fontSize="10" fontWeight="bold">
              −
            </text>
          </svg>
        </button>

        <span style={styles.sep} />

        {onAutoSum && (
          <div
            style={{ ...styles.menuContainer, display: "flex" }}
            ref={sumMenuRef}
          >
            <button
              style={formatBtnStyle("autoSum", false)}
              onMouseEnter={() => setHoveredBtn("autoSum")}
              onMouseLeave={() => setHoveredBtn(null)}
              onClick={() => onAutoSum("SUM")}
              title={`AutoSum (${AUTOSUM_SHORTCUT})`}
              aria-label="AutoSum"
            >
              <Sigma size={16} />
            </button>
            <button
              style={{
                ...formatBtnStyle("autoSumMenu", sumMenuOpen),
                width: 16,
                minWidth: 16,
                padding: 0,
              }}
              onMouseEnter={() => setHoveredBtn("autoSumMenu")}
              onMouseLeave={() => setHoveredBtn(null)}
              onClick={() => setSumMenuOpen(!sumMenuOpen)}
              title="More functions"
              aria-label="More AutoSum functions"
              aria-expanded={sumMenuOpen}
            >
              <ChevronDown size={12} />
            </button>
            {sumMenuOpen && (
              <div
                style={{
                  ...styles.menuDropdown,
                  minWidth: "180px",
                  left: "auto",
                  right: 0,
                }}
              >
                {AUTO_FUNCTIONS.map(({ fn, label }) => (
                  <button
                    key={fn}
                    style={{
                      ...styles.menuItem,
                      background:
                        hoveredMenuItem === `sum-${fn}`
                          ? "var(--bg-hover)"
                          : "transparent",
                    }}
                    onMouseEnter={() => setHoveredMenuItem(`sum-${fn}`)}
                    onMouseLeave={() => setHoveredMenuItem(null)}
                    onClick={() => {
                      setSumMenuOpen(false);
                      onAutoSum(fn);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          style={formatBtnStyle("filter", !!store.getFilter())}
          onMouseEnter={() => setHoveredBtn("filter")}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={toggleFilter}
          title={`${store.getFilter() ? "Remove filter" : "Create a filter"} (${FILTER_SHORTCUT})`}
          aria-pressed={!!store.getFilter()}
        >
          <Funnel size={16} />
        </button>

        <span style={styles.sep} />

        <label
          style={{
            ...styles.colorBtn,
            background:
              hoveredBtn === "textColor"
                ? "var(--toolbar-button-hover)"
                : "transparent",
          }}
          onMouseEnter={() => setHoveredBtn("textColor")}
          onMouseLeave={() => setHoveredBtn(null)}
          title="Text Color"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M11 2L5.5 16h2.25l1.12-3h6.25l1.12 3h2.25L13 2h-2zm-1.38 9L12 4.67 14.38 11H9.62z" />
          </svg>
          <span style={{ ...styles.colorSwatch, background: textColor }} />
          <input
            type="color"
            style={styles.colorInput}
            value={textColor}
            onChange={(e) => {
              setTextColor(e.target.value);
              applyFormat({ textColor: e.target.value });
            }}
          />
        </label>

        <label
          style={{
            ...styles.colorBtn,
            background:
              hoveredBtn === "bgColor"
                ? "var(--toolbar-button-hover)"
                : "transparent",
          }}
          onMouseEnter={() => setHoveredBtn("bgColor")}
          onMouseLeave={() => setHoveredBtn(null)}
          title="Fill Color"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M16.56 8.94L7.62 0 6.21 1.41l2.38 2.38-5.15 5.15c-.59.59-.59 1.54 0 2.12l5.5 5.5c.29.29.68.44 1.06.44s.77-.15 1.06-.44l5.5-5.5c.59-.58.59-1.53 0-2.12zM5.21 10L10 5.21 14.79 10H5.21zM19 11.5s-2 2.17-2 3.5c0 1.1.9 2 2 2s2-.9 2-2c0-1.33-2-3.5-2-3.5z" />
          </svg>
          <span style={{ ...styles.colorSwatch, background: bgColor }} />
          <input
            type="color"
            style={styles.colorInput}
            value={bgColor}
            onChange={(e) => {
              setBgColor(e.target.value);
              applyFormat({ backgroundColor: e.target.value });
            }}
          />
        </label>

        {/* Charts Button - Hidden behind BI feature flag */}
        {/* Enable with: ?bi=true in URL, or Ctrl+Shift+B */}
        {biEnabled && (
          <>
            <span style={styles.sep} />
            <button
              style={{
                ...styles.menuButton,
                background:
                  hoveredBtn === "charts"
                    ? "var(--toolbar-button-hover)"
                    : "transparent",
                color: "var(--accent-primary)",
                fontWeight: 600,
              }}
              onMouseEnter={() => setHoveredBtn("charts")}
              onMouseLeave={() => setHoveredBtn(null)}
              onClick={onOpenCharts}
              title="Create Chart (BI Layer)"
            >
              <BarChart2 size={18} />
              Charts
            </button>
          </>
        )}
      </div>
    </div>
  );
}
