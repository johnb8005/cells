type Theme = "light" | "dark" | "system";

type ThemeListener = (theme: Theme, resolvedTheme: "light" | "dark") => void;

class ThemeStore {
  private theme: Theme = "system";
  private listeners: Set<ThemeListener> = new Set();
  private mediaQuery: MediaQueryList | null = null;

  constructor() {
    // Load saved theme from localStorage
    const saved = localStorage.getItem("theme") as Theme | null;
    if (saved && ["light", "dark", "system"].includes(saved)) {
      this.theme = saved;
    }

    // Set up system theme listener
    if (typeof window !== "undefined") {
      this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      this.mediaQuery.addEventListener("change", this.handleSystemThemeChange);
    }

    // Apply theme on init
    this.applyTheme();
  }

  private handleSystemThemeChange = () => {
    if (this.theme === "system") {
      this.applyTheme();
      this.notifyListeners();
    }
  };

  private applyTheme() {
    const resolved = this.getResolvedTheme();
    document.documentElement.setAttribute("data-theme", resolved);
  }

  getTheme(): Theme {
    return this.theme;
  }

  getResolvedTheme(): "light" | "dark" {
    if (this.theme === "system") {
      return this.mediaQuery?.matches ? "dark" : "light";
    }
    return this.theme;
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    localStorage.setItem("theme", theme);
    this.applyTheme();
    this.notifyListeners();
  }

  toggleTheme() {
    const resolved = this.getResolvedTheme();
    this.setTheme(resolved === "light" ? "dark" : "light");
  }

  subscribe(listener: ThemeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners() {
    const resolved = this.getResolvedTheme();
    this.listeners.forEach((listener) => listener(this.theme, resolved));
  }
}

export const themeStore = new ThemeStore();
