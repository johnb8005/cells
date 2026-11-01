/**
 * Feature flags for enabling hidden/beta functionality
 *
 * Enable BI features via:
 * - URL parameter: ?bi=true
 * - localStorage: localStorage.setItem('eurosheets-bi-enabled', 'true')
 * - Keyboard shortcut: Ctrl+Shift+B (toggles)
 */

const BI_FEATURE_KEY = "eurosheets-bi-enabled";

class FeatureFlags {
  private biEnabled: boolean;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.biEnabled = this.checkBIEnabled();
    this.setupKeyboardShortcut();
  }

  private checkBIEnabled(): boolean {
    // Check URL parameter
    const params = new URLSearchParams(window.location.search);
    if (params.get("bi") === "true") {
      localStorage.setItem(BI_FEATURE_KEY, "true");
      return true;
    }

    // Check localStorage
    return localStorage.getItem(BI_FEATURE_KEY) === "true";
  }

  private setupKeyboardShortcut(): void {
    window.addEventListener("keydown", (e) => {
      // Ctrl+Shift+B to toggle BI features
      if (e.ctrlKey && e.shiftKey && e.key === "B") {
        e.preventDefault();
        this.toggleBI();
      }
    });
  }

  isBIEnabled(): boolean {
    return this.biEnabled;
  }

  enableBI(): void {
    this.biEnabled = true;
    localStorage.setItem(BI_FEATURE_KEY, "true");
    this.notify();
  }

  disableBI(): void {
    this.biEnabled = false;
    localStorage.removeItem(BI_FEATURE_KEY);
    this.notify();
  }

  toggleBI(): void {
    if (this.biEnabled) {
      this.disableBI();
    } else {
      this.enableBI();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const featureFlags = new FeatureFlags();
