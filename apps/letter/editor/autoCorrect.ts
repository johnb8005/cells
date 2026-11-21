// AutoCorrect, like Word's "AutoFormat as you type": straight quotes become
// curly ones, -- becomes a dash, (c) becomes ©, 1/2 becomes ½, and the first
// word of a sentence gets its capital. A correction is its own undo step, so
// Ctrl+Z right after one gives back what was typed, as in Word.

import { blockOf } from "./blocks";

export interface AutoCorrectOptions {
  /** "Straight quotes" with “smart quotes” */
  quotes: boolean;
  /** -- with an em dash, a spaced - or -- with an en dash */
  dashes: boolean;
  /** (c) ©, (r) ®, (tm) ™, (e) €, ... …, -> →, <- ←, => ⇒ */
  symbols: boolean;
  /** 1/2 ½, 1/4 ¼, 3/4 ¾ */
  fractions: boolean;
  /** Capitalize the first letter of sentences, and "i" on its own */
  capitalize: boolean;
}

export const DEFAULT_AUTOCORRECT: AutoCorrectOptions = {
  quotes: true,
  dashes: true,
  symbols: true,
  fractions: true,
  capitalize: true,
};

export const AUTOCORRECT_LABELS: Record<keyof AutoCorrectOptions, string> = {
  quotes: "Straight quotes with “smart quotes”",
  dashes: "Hyphens (--) with dashes (—)",
  symbols: "Symbols, like (c) to © and (tm) to ™",
  fractions: "Fractions (1/2) with fraction characters (½)",
  capitalize: "Capitalize the first letter of sentences",
};

const KEY = "letters-autocorrect";
let current: AutoCorrectOptions | null = null;

/** The options, from this browser (all on by default). */
export function loadAutoCorrect(): AutoCorrectOptions {
  if (current) return current;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    current = { ...DEFAULT_AUTOCORRECT, ...saved };
  } catch {
    current = { ...DEFAULT_AUTOCORRECT };
  }
  return current!;
}

export function saveAutoCorrect(options: AutoCorrectOptions): void {
  current = { ...options };
  try {
    localStorage.setItem(KEY, JSON.stringify(options));
  } catch {
    /* private mode */
  }
}

/** Replace the last `remove` characters before the caret with `insert`. */
export interface Correction {
  remove: number;
  insert: string;
}

const SYMBOLS: [string, string][] = [
  ["(c)", "©"],
  ["(r)", "®"],
  ["(tm)", "™"],
  ["(e)", "€"],
  ["...", "…"],
  ["->", "→"],
  ["<-", "←"],
  ["=>", "⇒"],
];

const FRACTIONS: Record<string, string> = {
  "1/2": "½",
  "1/4": "¼",
  "3/4": "¾",
};

/** Words ending in a full stop that don't end a sentence. */
const ABBREVIATIONS = new Set([
  "e.g.",
  "i.e.",
  "etc.",
  "vs.",
  "cf.",
  "approx.",
  "mr.",
  "mrs.",
  "ms.",
  "dr.",
  "st.",
  "no.",
  "fig.",
  "p.",
  "pp.",
]);

/** Where a quote opens: the start, after a space, a bracket or a dash. */
const OPENS = /[\s([{<—–\-“‘/]/;
/** Characters that end a word and so trigger corrections. */
const WORD_END = /^[\s.,;:!?)\]]$/;

/**
 * The correction for typing `typed` at the end of `before` (the paragraph's
 * text up to the caret, `typed` included), or null for none.
 */
export function autoCorrect(
  before: string,
  typed: string,
  options: AutoCorrectOptions = DEFAULT_AUTOCORRECT,
): Correction | null {
  if (!before.endsWith(typed) || typed.length !== 1) return null;
  const text = before.slice(0, -1);
  const prev = text.slice(-1);

  if (options.quotes && (typed === '"' || typed === "'")) {
    const open = prev === "" || OPENS.test(prev);
    const insert = typed === '"' ? (open ? "“" : "”") : open ? "‘" : "’";
    return { remove: 1, insert };
  }

  if (options.symbols) {
    const lower = before.toLowerCase();
    for (const [from, to] of SYMBOLS)
      if (from.endsWith(typed) && lower.endsWith(from))
        return { remove: from.length, insert: to };
  }

  if (!WORD_END.test(typed)) return null;

  if (options.dashes) {
    // word--word: an em dash
    const joined = /\S--([^\s-]+)$/.exec(text);
    if (joined)
      return {
        remove: joined[1]!.length + 3,
        insert: `—${joined[1]}${typed}`,
      };
    // word - or word -- followed by a space: an en dash
    const spaced = /\S (--?)$/.exec(text);
    if (spaced && typed === " ")
      return { remove: spaced[1]!.length + 1, insert: "– " };
  }

  if (options.fractions) {
    const m = /(?:^|\s)(\d\/\d)$/.exec(text);
    const fraction = m && FRACTIONS[m[1]!];
    if (fraction) return { remove: 4, insert: fraction + typed };
  }

  if (options.capitalize) {
    const m = /(?:^|\s)([\p{L}'’]+)$/u.exec(text);
    const word = m?.[1];
    if (word && /^\p{Ll}/u.test(word)) {
      const start = text.length - word.length;
      const capital = { remove: word.length + 1, insert: "" };
      // "i", "i'm", "i'll" on their own
      if (/^i(['’]\p{L}+)?$/u.test(word)) {
        capital.insert = `I${word.slice(1)}${typed}`;
        return capital;
      }
      if (startsSentence(text.slice(0, start))) {
        capital.insert = word[0]!.toUpperCase() + word.slice(1) + typed;
        return capital;
      }
    }
  }
  return null;
}

/** Whether a word after `before` is the first of a sentence. */
function startsSentence(before: string): boolean {
  if (before.trim() === "") return true;
  if (!/\s$/.test(before)) return false;
  const last = /(\S+)\s+$/.exec(before)?.[1] ?? "";
  // Strip closing quotes and brackets: He said "Go." Then…
  const bare = last.replace(/["'”’)\]]+$/, "");
  if (!/[.!?]$/.test(bare)) return false;
  if (ABBREVIATIONS.has(bare.toLowerCase())) return false;
  // A single letter and a stop is an initial (J. Smith)
  return !/^\p{L}\.$/u.test(bare);
}

/**
 * Apply the correction for the character just typed at the caret. Returns
 * whether the text changed; `beforeChange` runs first (to save an undo step).
 */
export function applyAutoCorrect(
  root: HTMLElement,
  typed: string,
  options: AutoCorrectOptions,
  beforeChange: () => void = () => {},
): boolean {
  const sel = root.ownerDocument.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode) return false;
  const node = sel.anchorNode;
  if (node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return false;
  const parent = node.parentElement;
  if (parent?.closest("pre, code, .doc-toc")) return false;
  const block = blockOf(root, node);
  if (!block) return false;
  const offset = sel.anchorOffset;
  const range = root.ownerDocument.createRange();
  range.setStart(block, 0);
  range.setEnd(node, offset);
  const fix = autoCorrect(range.toString(), typed, options);
  if (!fix || fix.remove > offset) return false;
  const textNode = node as Text;
  beforeChange();
  textNode.replaceData(offset - fix.remove, fix.remove, fix.insert);
  sel.collapse(textNode, offset - fix.remove + fix.insert.length);
  return true;
}
