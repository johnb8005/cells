export interface Document {
  id: string;
  title: string;
  content: string; // HTML (older documents were Markdown, converted on load)
  createdAt: number;
  updatedAt: number;
  /** Insert > Header & footer: text and page numbers on every printed page */
  headerFooter?: HeaderFooter;
  /** File > Page setup: paper size, orientation and margins (A4 when unset) */
  pageSetup?: PageSetup;
}

export type PaperSize = "a4" | "letter" | "legal" | "a5";
export type Orientation = "portrait" | "landscape";

/** Page margins in cm. */
export interface PageMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Word's Layout > Size, Orientation and Margins. */
export interface PageSetup {
  size: PaperSize;
  orientation: Orientation;
  margins: PageMargins;
  /**
   * Word's header and footer distance from the page edge, in cm (Layout >
   * Margins > Header / Footer), when the file sets one. Without it the
   * header and footer sit in the middle of the margin, as Letter's own do.
   */
  headerDistance?: number;
  footerDistance?: number;
  /**
   * The font body text takes when nothing else sets one: a Word file's own
   * (its Normal style or document defaults, such as the theme's Calibri).
   * Without it, Letter's Arial.
   */
  font?: string;
}

/** Where page numbers go, like Word's Insert > Page Number. */
export type PageNumberPosition = "none" | "header" | "footer";
export type PageNumberAlign = "left" | "center" | "right";
/** "3", or "Page 3 of 5" */
export type PageNumberFormat = "number" | "pageOfTotal";

export interface HeaderFooter {
  /** Plain text at the top of each page */
  header: string;
  /** Plain text at the bottom of each page */
  footer: string;
  /** Where the header text sits (left when absent), as Word's file had it */
  headerAlign?: PageNumberAlign;
  /** Where the footer text sits (left when absent), as Word's file had it */
  footerAlign?: PageNumberAlign;
  pageNumbers: PageNumberPosition;
  pageNumberAlign: PageNumberAlign;
  pageNumberFormat: PageNumberFormat;
  /** Word's "Different first page": nothing on page 1 (a letter's first page) */
  differentFirstPage: boolean;
  /**
   * A Word file's header as Word laid it out (several lines, a logo, a
   * letterhead table, a rule under it), as HTML; page fields are
   * <span class="hf-page"> and <span class="hf-pages">. When set, it is
   * shown and saved instead of `header`, which stays its plain text.
   */
  headerHtml?: string;
  /** The footer as Word laid it out (see headerHtml) */
  footerHtml?: string;
  /** Page 1's own header with "Different first page" (a letterhead) */
  firstHeaderHtml?: string;
  /** Page 1's own footer with "Different first page" */
  firstFooterHtml?: string;
  /** How a Word file's one-line header looks (Letter's grey 9pt Arial when absent) */
  headerLook?: BandLook;
  /** How a Word file's one-line footer looks (see headerLook) */
  footerLook?: BandLook;
  /**
   * A Word file's later sections, each starting on a new page at its
   * section break (<div class="page-break" data-section="1">): their own
   * header and footer. The fields above are the first section's.
   */
  sections?: SectionBands[];
}

/** One section's own header and footer (see HeaderFooter.sections). */
export interface SectionBands {
  header: string;
  footer: string;
  headerAlign?: PageNumberAlign;
  footerAlign?: PageNumberAlign;
  headerHtml?: string;
  footerHtml?: string;
  headerLook?: BandLook;
  footerLook?: BandLook;
}

/**
 * The font of a Word file's one-line header or footer: its name (the
 * document's body font when absent), size in points (11 when absent) and
 * colour as RRGGBB (black when absent).
 */
export interface BandLook {
  font?: string;
  size?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

export interface DocumentMetadata {
  wordCount: number;
  charCount: number;
  readingTime: number; // minutes
}
