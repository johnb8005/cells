// Locale store for app-wide locale settings

const LOCALE_STORAGE_KEY = "eurosheets-locale";
const DECIMALS_STORAGE_KEY = "eurosheets-decimals";

export interface LocaleSettings {
  locale: string;
  currency: string;
  decimals: number;
}

// Map locale codes to default currencies
const LOCALE_CURRENCIES: Record<string, string> = {
  "en-US": "USD",
  "en-GB": "GBP",
  "de-DE": "EUR",
  "fr-FR": "EUR",
  "es-ES": "EUR",
  "it-IT": "EUR",
  "pt-BR": "BRL",
  "nl-NL": "EUR",
  "ja-JP": "JPY",
  "zh-CN": "CNY",
  "ko-KR": "KRW",
  "de-CH": "CHF",
  "fr-CH": "CHF",
};

type LocaleListener = () => void;

class LocaleStore {
  private locale: string;
  private decimals: number;
  private listeners: Set<LocaleListener> = new Set();

  constructor() {
    // Load from localStorage or use browser default
    const savedLocale = localStorage.getItem(LOCALE_STORAGE_KEY);
    const savedDecimals = localStorage.getItem(DECIMALS_STORAGE_KEY);

    this.locale = savedLocale || navigator.language || "en-US";
    this.decimals = savedDecimals ? parseInt(savedDecimals, 10) : 2;
  }

  getLocale(): string {
    return this.locale;
  }

  setLocale(locale: string): void {
    this.locale = locale;
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    this.notify();
  }

  getDecimals(): number {
    return this.decimals;
  }

  setDecimals(decimals: number): void {
    this.decimals = Math.max(0, Math.min(10, decimals));
    localStorage.setItem(DECIMALS_STORAGE_KEY, String(this.decimals));
    this.notify();
  }

  increaseDecimals(): void {
    this.setDecimals(this.decimals + 1);
  }

  decreaseDecimals(): void {
    this.setDecimals(this.decimals - 1);
  }

  getCurrency(): string {
    return LOCALE_CURRENCIES[this.locale] || "USD";
  }

  getSettings(): LocaleSettings {
    return {
      locale: this.locale,
      currency: this.getCurrency(),
      decimals: this.decimals,
    };
  }

  // Format a number according to current locale settings
  formatNumber(value: number, options?: { decimals?: number }): string {
    const decimals = options?.decimals ?? this.decimals;
    return new Intl.NumberFormat(this.locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  }

  // Format as currency
  formatCurrency(value: number): string {
    return new Intl.NumberFormat(this.locale, {
      style: "currency",
      currency: this.getCurrency(),
    }).format(value);
  }

  // Format as percentage
  formatPercent(value: number, options?: { decimals?: number }): string {
    const decimals = options?.decimals ?? Math.min(this.decimals, 2);
    return new Intl.NumberFormat(this.locale, {
      style: "percent",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value / 100);
  }

  // Format a date
  formatDate(
    value: Date,
    style: "short" | "medium" | "long" = "medium",
  ): string {
    const options: Intl.DateTimeFormatOptions =
      style === "short"
        ? { dateStyle: "short" }
        : style === "long"
          ? { dateStyle: "long" }
          : { dateStyle: "medium" };
    return new Intl.DateTimeFormat(this.locale, options).format(value);
  }

  subscribe(listener: LocaleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const localeStore = new LocaleStore();
