// A note is Markdown: its body is plain text, or a bullet list written as
// Markdown list items ("- milk"). These helpers switch between the two and
// write the .md file a note exports to.

export type NoteKind = "text" | "list";

const ITEM = /^\s*[-*+]\s?/;

/** Plain text to a bullet list: every non-empty line becomes an item. */
export function textToList(body: string): string {
  const lines = body.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) return "- ";
  return lines.map((line) => `- ${line.replace(ITEM, "").trim()}`).join("\n");
}

/** A bullet list back to plain text: one line per item, markers removed. */
export function listToText(body: string): string {
  return body
    .split("\n")
    .map((line) => line.replace(ITEM, ""))
    .join("\n")
    .replace(/\s+$/, "");
}

/**
 * Enter in a bullet list: starts a new item after the caret. Returns the new
 * body and caret, or null to let the browser handle the key.
 */
export function continueList(
  body: string,
  caret: number,
): { body: string; caret: number } | null {
  const lineStart = body.lastIndexOf("\n", caret - 1) + 1;
  const lineEnd = body.indexOf("\n", caret);
  const line = body.slice(lineStart, lineEnd === -1 ? body.length : lineEnd);
  // Enter on an empty item does nothing, so a list never grows empty items
  if (line.replace(ITEM, "").trim() === "" && caret === lineStart + line.length)
    return { body, caret };
  const insert = "\n- ";
  return {
    body: body.slice(0, caret) + insert + body.slice(caret),
    caret: caret + insert.length,
  };
}

/** The .md file for a note: the title as a heading, then the body. */
export function noteToMarkdown(title: string, body: string): string {
  const parts = [];
  if (title.trim()) parts.push(`# ${title.trim()}`);
  const text = body.replace(/\s+$/, "");
  if (text.replace(ITEM, "").trim()) parts.push(text);
  return parts.join("\n\n") + "\n";
}

/** A file name for the exported note ("Shopping list.md"). */
export function markdownFileName(title: string): string {
  const name = title
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${name || "Note"}.md`;
}
