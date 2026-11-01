// Opening a spreadsheet file Cells didn't make: .xlsx, .csv, and the many
// ".xls" files that are really .xlsx, CSV/TSV text, or an Excel web page.
import {
  sniffFile,
  type SniffedFormat,
} from "@desk/platform/storage/fileSniff";
import {
  htmlTableRows,
  importFromCsv,
  importFromXlsx,
  importRows,
} from "./xlsx";

/** A file Cells can't read; the message is for the user. */
export class UnsupportedSpreadsheetError extends Error {}

/** The sheet name for a file name: the name without its extension. */
export function sheetNameFromFile(name: string): string {
  return name.replace(/\.(xlsx|xls|csv|tsv)$/i, "");
}

/**
 * Import `file` into the open workbook. Returns "xlsx" when it was a real
 * Excel workbook (it can be saved back as one), "rows" when it was rows of
 * text (CSV, TSV, a web page table), which open as a copy.
 */
export async function importSpreadsheetFile(
  file: File,
  format?: SniffedFormat,
): Promise<"xlsx" | "rows"> {
  format ??= await sniffFile(file);
  assertReadable(file, format);
  switch (format) {
    case "zip":
      await importFromXlsx(file);
      return "xlsx";
    case "text":
      await importFromCsv(file);
      return "rows";
    case "html": {
      const rows = htmlTableRows(await file.text());
      if (rows.length === 0)
        throw new UnsupportedSpreadsheetError(
          `“${file.name}” has no table in it.`,
        );
      importRows(rows);
      return "rows";
    }
    default:
      throw new UnsupportedSpreadsheetError(`Cells can't read “${file.name}”.`);
  }
}

/** Throws UnsupportedSpreadsheetError for formats Cells can't import. */
export function assertReadable(file: File, format: SniffedFormat): void {
  if (format === "ole")
    throw new UnsupportedSpreadsheetError(
      `“${file.name}” is an old Excel 97-2003 file, which Cells can't read yet. Save it as .xlsx in Excel and try again.`,
    );
  if (format !== "zip" && format !== "text" && format !== "html")
    throw new UnsupportedSpreadsheetError(`Cells can't read “${file.name}”.`);
}
