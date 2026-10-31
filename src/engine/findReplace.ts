// Pure text matching for Edit > Find and replace. No imports of store or the
// WASM engine so it stays unit-testable; findOps.ts wires it to the sheets.

export interface FindOptions {
  matchCase?: boolean;
  /** The whole cell must equal the search text */
  entireCell?: boolean;
  /** The search text is a regular expression */
  regex?: boolean;
  /** Look at formula text too (=SUM(A1:A3)), not just what cells show */
  formulas?: boolean;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The search as a RegExp, or null when it is empty or not a valid regex. */
export function searchPattern(
  query: string,
  options: FindOptions = {},
): RegExp | null {
  if (query === "") return null;
  const source = options.regex ? query : escapeRegex(query);
  const anchored = options.entireCell ? `^(?:${source})$` : source;
  try {
    return new RegExp(anchored, options.matchCase ? "g" : "gi");
  } catch {
    return null;
  }
}

/** Whether a cell's text matches the search. */
export function textMatches(text: string, pattern: RegExp): boolean {
  pattern.lastIndex = 0;
  const found = pattern.test(text);
  pattern.lastIndex = 0;
  return found;
}

/**
 * Replace every match in a cell's text. With a regex search, $1 in the
 * replacement inserts a captured group; otherwise it is taken literally.
 */
export function replaceText(
  text: string,
  pattern: RegExp,
  replacement: string,
  options: FindOptions = {},
): string {
  pattern.lastIndex = 0;
  const result = options.regex
    ? text.replace(pattern, replacement)
    : text.replace(pattern, () => replacement);
  pattern.lastIndex = 0;
  return result;
}

export interface MatchPosition {
  sheetIndex: number;
  row: number;
  col: number;
}

/** Reading order: sheet by sheet, then row by row, then left to right. */
export function compareMatches(a: MatchPosition, b: MatchPosition): number {
  return a.sheetIndex - b.sheetIndex || a.row - b.row || a.col - b.col;
}

/**
 * The match to go to from `from`: the next one after it in reading order
 * (or the previous one going backwards), wrapping around at the end.
 */
export function stepMatch<T extends MatchPosition>(
  matches: T[],
  from: MatchPosition,
  forward: boolean,
): T | undefined {
  if (matches.length === 0) return undefined;
  if (forward) {
    return matches.find((m) => compareMatches(m, from) > 0) ?? matches[0];
  }
  for (let i = matches.length - 1; i >= 0; i--) {
    if (compareMatches(matches[i], from) < 0) return matches[i];
  }
  return matches[matches.length - 1];
}
