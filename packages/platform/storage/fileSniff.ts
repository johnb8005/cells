// What a file really is, from its first bytes. Files named .doc or .xls are
// often something else: a .docx/.xlsx renamed, a web page Word or Excel saved
// with the old extension, or plain CSV/TSV text.

export type SniffedFormat =
  /** A zip container: .docx / .xlsx */
  | "zip"
  /** An old binary Office file (Word 97-2003 .doc, Excel 97-2003 .xls) */
  | "ole"
  | "rtf"
  | "html"
  | "text"
  | "binary";

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

export function sniffFormat(bytes: Uint8Array): SniffedFormat {
  if (startsWith(bytes, ZIP)) return "zip";
  if (startsWith(bytes, OLE)) return "ole";
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 1024))
    .replace(/^﻿/, "")
    .trimStart()
    .toLowerCase();
  if (head.startsWith("{\\rtf")) return "rtf";
  if (
    /^<(!doctype html|html|\?xml[^>]*>\s*<html|table|meta|head|body)\b/.test(
      head,
    )
  )
    return "html";
  // Text has no NUL bytes in its first KB
  return bytes.subarray(0, 1024).includes(0) ? "binary" : "text";
}

export async function sniffFile(file: Blob): Promise<SniffedFormat> {
  return sniffFormat(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
}
