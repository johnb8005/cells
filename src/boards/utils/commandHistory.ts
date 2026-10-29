import { Element } from "../types";

export interface Command {
  type: "create" | "update" | "delete" | "batch";
  execute: () => void;
  undo: () => void;
}

export class CommandHistory {
  private history: Command[] = [];
  private currentIndex = -1;
  private maxHistory = 100;

  execute(command: Command) {
    // Remove any commands after current index (when undoing then doing new action)
    this.history = this.history.slice(0, this.currentIndex + 1);

    // Execute the command
    command.execute();

    // Add to history
    this.history.push(command);
    this.currentIndex++;

    // Limit history size
    if (this.history.length > this.maxHistory) {
      this.history.shift();
      this.currentIndex--;
    }
  }

  undo() {
    if (!this.canUndo()) return;

    const command = this.history[this.currentIndex];
    command.undo();
    this.currentIndex--;
  }

  redo() {
    if (!this.canRedo()) return;

    this.currentIndex++;
    const command = this.history[this.currentIndex];
    command.execute();
  }

  canUndo(): boolean {
    return this.currentIndex >= 0;
  }

  canRedo(): boolean {
    return this.currentIndex < this.history.length - 1;
  }

  clear() {
    this.history = [];
    this.currentIndex = -1;
  }
}

// Command creators
export function createElementCommand(
  element: Element,
  onCreate: (el: Element) => void,
  onDelete: (id: string) => void,
): Command {
  return {
    type: "create",
    execute: () => onCreate(element),
    undo: () => onDelete(element.id),
  };
}

export function updateElementCommand(
  elementId: string,
  oldData: Partial<Element>,
  newData: Partial<Element>,
  onUpdate: (id: string, updates: Partial<Element>) => void,
): Command {
  return {
    type: "update",
    execute: () => onUpdate(elementId, newData),
    undo: () => onUpdate(elementId, oldData),
  };
}

export function deleteElementCommand(
  element: Element,
  onCreate: (el: Element) => void,
  onDelete: (id: string) => void,
): Command {
  return {
    type: "delete",
    execute: () => onDelete(element.id),
    undo: () => onCreate(element),
  };
}

export function batchCommand(commands: Command[]): Command {
  return {
    type: "batch",
    execute: () => commands.forEach((cmd) => cmd.execute()),
    undo: () => commands.reverse().forEach((cmd) => cmd.undo()),
  };
}
