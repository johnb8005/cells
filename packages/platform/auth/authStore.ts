export interface User {
  id: string;
  username: string;
}

type AuthListener = (user: User | null) => void;

class AuthStore {
  private user: User | null = null;
  private listeners: Set<AuthListener> = new Set();

  constructor() {
    // Load saved user from localStorage
    const saved = localStorage.getItem("eurosheets-user");
    if (saved) {
      try {
        this.user = JSON.parse(saved);
      } catch {
        localStorage.removeItem("eurosheets-user");
      }
    }
  }

  getUser(): User | null {
    return this.user;
  }

  isLoggedIn(): boolean {
    return this.user !== null;
  }

  // Mock login - in production this would verify WebAuthn credential
  login(username: string): User {
    const user: User = {
      id: crypto.randomUUID(),
      username,
    };
    this.user = user;
    localStorage.setItem("eurosheets-user", JSON.stringify(user));
    this.notifyListeners();
    return user;
  }

  logout(): void {
    this.user = null;
    localStorage.removeItem("eurosheets-user");
    this.notifyListeners();
  }

  subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    this.listeners.forEach((listener) => listener(this.user));
  }
}

export const authStore = new AuthStore();
