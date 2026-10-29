import { Element } from "./types";

const STORAGE_KEY = "desk-boards";

interface BoardsState {
  boards: {
    id: string;
    name: string;
    created_at: number;
    updated_at: number;
  }[];
  elements: Element[];
}

type Listener = () => void;

class BoardsStore {
  private state: BoardsState;
  private listeners: Set<Listener> = new Set();

  constructor() {
    this.state = this.loadFromStorage();

    // Create default board if none exists
    if (this.state.boards.length === 0) {
      const now = Date.now();
      this.state.boards.push({
        id: "board-1",
        name: "My Board",
        created_at: now,
        updated_at: now,
      });
      this.saveToStorage();
    }
  }

  private loadFromStorage(): BoardsState {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.error("Failed to load boards from storage:", e);
    }
    return { boards: [], elements: [] };
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (e) {
      console.error("Failed to save boards to storage:", e);
    }
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Board operations
  getBoards() {
    return this.state.boards;
  }

  getBoard(id: string) {
    return this.state.boards.find((b) => b.id === id);
  }

  createBoard(name: string): string {
    const id = `board-${Date.now()}`;
    const now = Date.now();
    this.state.boards.push({
      id,
      name,
      created_at: now,
      updated_at: now,
    });
    this.saveToStorage();
    this.notify();
    return id;
  }

  updateBoard(id: string, name: string): void {
    const board = this.state.boards.find((b) => b.id === id);
    if (board) {
      board.name = name;
      board.updated_at = Date.now();
      this.saveToStorage();
      this.notify();
    }
  }

  deleteBoard(id: string): void {
    this.state.boards = this.state.boards.filter((b) => b.id !== id);
    this.state.elements = this.state.elements.filter((e) => e.board_id !== id);
    this.saveToStorage();
    this.notify();
  }

  // Element operations
  getElements(boardId: string): Element[] {
    return this.state.elements
      .filter((e) => e.board_id === boardId)
      .sort((a, b) => a.z_index - b.z_index);
  }

  createElement(element: Element): Element {
    this.state.elements.push(element);
    this.saveToStorage();
    this.notify();
    return element;
  }

  updateElement(id: string, updates: Partial<Element>): void {
    const index = this.state.elements.findIndex((e) => e.id === id);
    if (index !== -1) {
      this.state.elements[index] = {
        ...this.state.elements[index],
        ...updates,
        updated_at: Date.now(),
      };
      this.saveToStorage();
      this.notify();
    }
  }

  deleteElement(id: string): void {
    this.state.elements = this.state.elements.filter((e) => e.id !== id);
    this.saveToStorage();
    this.notify();
  }

  updateElementZIndices(updates: { id: string; z_index: number }[]): void {
    updates.forEach(({ id, z_index }) => {
      const element = this.state.elements.find((e) => e.id === id);
      if (element) {
        element.z_index = z_index;
        element.updated_at = Date.now();
      }
    });
    this.saveToStorage();
    this.notify();
  }

  // Get next z-index for new elements
  getNextZIndex(boardId: string): number {
    const elements = this.getElements(boardId);
    if (elements.length === 0) return 0;
    return Math.max(...elements.map((e) => e.z_index)) + 1;
  }
}

export const boardsStore = new BoardsStore();
