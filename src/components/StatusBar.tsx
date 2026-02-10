import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import './StatusBar.css';

// Version is injected at build time via src/version.ts
import { APP_VERSION } from '../version';
const VERSION = APP_VERSION;

const LOCALE_STORAGE_KEY = 'eurosheets-locale';

const AVAILABLE_LOCALES = [
  { code: 'en-US', label: 'English (US)', region: 'US' },
  { code: 'en-GB', label: 'English (UK)', region: 'GB' },
  { code: 'de-DE', label: 'Deutsch', region: 'DE' },
  { code: 'fr-FR', label: 'Français', region: 'FR' },
  { code: 'es-ES', label: 'Español', region: 'ES' },
  { code: 'it-IT', label: 'Italiano', region: 'IT' },
  { code: 'pt-BR', label: 'Português (BR)', region: 'BR' },
  { code: 'nl-NL', label: 'Nederlands', region: 'NL' },
  { code: 'ja-JP', label: '日本語', region: 'JP' },
  { code: 'zh-CN', label: '中文 (简体)', region: 'CN' },
  { code: 'ko-KR', label: '한국어', region: 'KR' },
];

export function StatusBar() {
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedLocale, setSelectedLocale] = useState(() => {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    return saved || navigator.language || 'en-US';
  });
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    if (showDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showDropdown]);

  const handleLocaleChange = (code: string) => {
    setSelectedLocale(code);
    localStorage.setItem(LOCALE_STORAGE_KEY, code);
    setShowDropdown(false);
  };

  // Get display name for current locale
  const getRegionName = (localeCode: string) => {
    try {
      const region = new Intl.DisplayNames([localeCode], { type: 'region' });
      const regionCode = localeCode.split('-')[1] || 'US';
      return region.of(regionCode) || regionCode;
    } catch {
      return localeCode;
    }
  };

  const regionName = getRegionName(selectedLocale);
  const currentLocaleInfo = AVAILABLE_LOCALES.find(l => l.code === selectedLocale);

  return (
    <div className="status-bar">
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
                className={`status-bar-locale-item ${selectedLocale === locale.code ? 'selected' : ''}`}
                onClick={() => handleLocaleChange(locale.code)}
              >
                <span className="locale-label">{locale.label}</span>
                <span className="locale-region">{getRegionName(locale.code)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="status-bar-separator">|</span>
      <span className="status-bar-item">v{VERSION}</span>
      <span className="status-bar-separator">|</span>
      <span className="status-bar-item">Cells</span>
    </div>
  );
}
