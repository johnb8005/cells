import React, { useState, useEffect, useRef } from "react";
import {
  ChevronDown,
  Check,
  Circle,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import "./StatusBar.css";
import { localeStore } from "../engine/localeStore";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { computeSelectionStats } from "../engine/selectionStats";

export type SaveState = "saved" | "saving" | "error";

// Version is injected at build time via @desk/platform/version
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";

const AVAILABLE_LOCALES = [
  { code: "en-US", label: "English (US)", region: "US" },
  { code: "en-GB", label: "English (UK)", region: "GB" },
  { code: "de-DE", label: "Deutsch", region: "DE" },
  { code: "de-CH", label: "Deutsch (CH)", region: "CH" },
  { code: "fr-FR", label: "Français", region: "FR" },
  { code: "fr-CH", label: "Français (CH)", region: "CH" },
  { code: "es-ES", label: "Español", region: "ES" },
  { code: "it-IT", label: "Italiano", region: "IT" },
  { code: "pt-BR", label: "Português (BR)", region: "BR" },
  { code: "nl-NL", label: "Nederlands", region: "NL" },
  { code: "ja-JP", label: "日本語", region: "JP" },
  { code: "zh-CN", label: "中文 (简体)", region: "CN" },
  { code: "ko-KR", label: "한국어", region: "KR" },
];

interface StatusBarProps {
  saveState?: SaveState;
  /** Desktop app: the workbook's file on disk, instead of this browser's copy */
  file?: { path: string | null; dirty: boolean };
}

function FileIndicator({
  path,
  dirty,
}: {
  path: string | null;
  dirty: boolean;
}) {
  if (dirty)
    return (
      <span className="status-bar-save" title="Save with Ctrl+S">
        <Circle size={8} fill="currentColor" />
        Unsaved changes
      </span>
    );
  if (!path) return <span className="status-bar-save" />;
  return (
    <span className="status-bar-save" title={path}>
      <Check size={12} />
      Saved
    </span>
  );
}

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "saving") {
    return (
      <span className="status-bar-save" aria-live="polite">
        <Loader2 size={12} className="status-bar-spin" />
        Saving…
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="status-bar-save error" role="alert">
        <AlertTriangle size={12} />
        Couldn't save changes
      </span>
    );
  }
  return (
    <span
      className="status-bar-save"
      title="Your workbook is stored in this browser only"
    >
      <Check size={12} />
      Saved on this device
    </span>
  );
}

export function StatusBar({ saveState = "saved", file }: StatusBarProps) {
  const [showDropdown, setShowDropdown] = useState(false);
  const [, forceUpdate] = useState({});
  const [selectedLocale, setSelectedLocale] = useState(localeStore.getLocale());
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Subscribe to locale changes
  useEffect(() => {
    return localeStore.subscribe(() => {
      setSelectedLocale(localeStore.getLocale());
    });
  }, []);

  // Keep the selection summary in sync with selection and cell edits
  useEffect(() => {
    const unsubSelection = selection.subscribe(() => forceUpdate({}));
    const unsubStore = store.subscribe(() => forceUpdate({}));
    return () => {
      unsubSelection();
      unsubStore();
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    if (showDropdown) {
      document.addEventListener("mousedown", handleClickOutside);
      return () =>
        document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showDropdown]);

  const handleLocaleChange = (code: string) => {
    localeStore.setLocale(code);
    setShowDropdown(false);
  };

  // Get display name for current locale
  const getRegionName = (localeCode: string) => {
    try {
      const region = new Intl.DisplayNames([localeCode], { type: "region" });
      const regionCode = localeCode.split("-")[1] || "US";
      return region.of(regionCode) || regionCode;
    } catch {
      return localeCode;
    }
  };

  // Get currency symbol for a locale
  const getCurrencySymbol = (localeCode: string) => {
    const currencies: Record<string, string> = {
      "en-US": "USD",
      "en-GB": "GBP",
      "de-DE": "EUR",
      "de-CH": "CHF",
      "fr-FR": "EUR",
      "fr-CH": "CHF",
      "es-ES": "EUR",
      "it-IT": "EUR",
      "pt-BR": "BRL",
      "nl-NL": "EUR",
      "ja-JP": "JPY",
      "zh-CN": "CNY",
      "ko-KR": "KRW",
    };
    const currency = currencies[localeCode] || "USD";
    try {
      return (
        new Intl.NumberFormat(localeCode, { style: "currency", currency })
          .formatToParts(0)
          .find((p) => p.type === "currency")?.value || currency
      );
    } catch {
      return currency;
    }
  };

  const regionName = getRegionName(selectedLocale);

  // Only summarise multi-cell selections, like Sheets does
  const range = selection.getSelectionRange();
  const isMultiCell =
    range !== null &&
    (range.start.row !== range.end.row || range.start.col !== range.end.col);
  const stats = isMultiCell
    ? computeSelectionStats(store.getAllCells(), range)
    : null;
  const formatNumber = (n: number) =>
    new Intl.NumberFormat(selectedLocale, { maximumFractionDigits: 4 }).format(
      n,
    );
  const currentCurrency = getCurrencySymbol(selectedLocale);

  return (
    <div className="status-bar">
      {file ? (
        <FileIndicator path={file.path} dirty={file.dirty} />
      ) : (
        <SaveIndicator state={saveState} />
      )}
      <div className="status-bar-spacer" />
      {stats && stats.count > 0 && (
        <div className="status-bar-stats" aria-label="Selection summary">
          {stats.numericCount > 0 && (
            <>
              <span>
                Sum: <strong>{formatNumber(stats.sum)}</strong>
              </span>
              {stats.average !== null && (
                <span>
                  Average: <strong>{formatNumber(stats.average)}</strong>
                </span>
              )}
            </>
          )}
          <span>
            Count: <strong>{stats.count}</strong>
          </span>
        </div>
      )}
      <div className="status-bar-locale" ref={dropdownRef}>
        <button
          className="status-bar-locale-btn"
          onClick={() => setShowDropdown(!showDropdown)}
        >
          {regionName}
          <ChevronDown size={12} />
        </button>
        {showDropdown && (
          <div className="status-bar-locale-dropdown">
            {AVAILABLE_LOCALES.map((locale) => (
              <button
                key={locale.code}
                className={`status-bar-locale-item ${selectedLocale === locale.code ? "selected" : ""}`}
                onClick={() => handleLocaleChange(locale.code)}
              >
                <span className="locale-label">{locale.label}</span>
                <span className="locale-currency">
                  {getCurrencySymbol(locale.code)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      {APP_RELEASE !== "dev" && (
        <>
          <span className="status-bar-separator">|</span>
          <span className="status-bar-item" title={`Build ${APP_VERSION}`}>
            {APP_RELEASE}
          </span>
        </>
      )}
      <span className="status-bar-separator">|</span>
      <InstallButton appId="cells" />
      <ProductSwitcher currentProduct="cells" />
    </div>
  );
}
