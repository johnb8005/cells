import init, { Model, getTokens, MarkedToken } from "@ironcalc/wasm";
import { store } from "./store";
import { type CellRange, parseCellKey } from "./types";
import { assetPath } from "@desk/platform/config";
import { localeStore } from "./localeStore";
import { isErrorValue } from "./formulaUtils";
import { nameFormula } from "./names";
import {
  excelCode,
  formatExcelNumber,
  isExcelFormat,
} from "./excelNumberFormat";
import {
  type DateKind,
  formatSerial,
  isDateFormat,
  parseDateInput,
} from "./dates";
import {
  absoluteFormula,
  areasOf,
  change,
  loopBreakers,
  type LoopCell,
} from "./iterate";

/** Where the scratch copies of circular formulas are worked out (0-based). */
const SCRATCH_COL = 16_382;
const SCRATCH_LAST_ROW = 1_048_575;

class FormulaEngine {
  private model: Model | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  // Formula cells whose result IronCalc formats as a date (TODAY(), DATE()...)
  private dateKinds = new Map<string, DateKind>();
  // Circular formulas' values from the last iteration (iterative workbooks)
  private circular = new Map<string, string | number | null>();

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        // Initialize WASM with the correct path (handles subdirectory deployments)
        await init(assetPath("wasm_bg.wasm"));
        // Create a new model with default settings
        // IronCalc uses 1-based indices for rows/columns
        // Locale format: "en", timezone: "UTC", language: "en"
        this.model = new Model("EuroSheets", "en", "UTC", "en");
        this.initialized = true;
        console.log("IronCalc initialized successfully");
      } catch (error) {
        console.error("Failed to initialize IronCalc:", error);
        throw error;
      }
    })();

    return this.initPromise;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  // IronCalc sheet index of a store sheet (the active one by default).
  // The engine keeps one IronCalc sheet per tab, in the same order.
  private sheetIndex(sheetId?: string): number {
    const workbook = store.getWorkbook();
    const id = sheetId ?? workbook.activeSheetId;
    return Math.max(
      0,
      workbook.sheets.findIndex((s) => s.id === id),
    );
  }

  // Set a cell value (formula or plain value) on the active sheet
  // Note: IronCalc uses 1-based row/column
  setCellValue(row: number, col: number, value: string | number | null): void {
    if (!this.model) {
      console.warn("IronCalc not initialized!");
      return;
    }

    const input = value === null ? "" : String(value);
    try {
      this.model.setUserInput(this.sheetIndex(), row + 1, col + 1, input);
      this.model.evaluate();
      // Formulas on any sheet may depend on this cell
      this.updateAllComputedValues();
    } catch (error) {
      console.error(`Error setting cell (${row}, ${col}):`, error);
    }
  }

  /** Set many cells on the active sheet, evaluating once at the end (sorting). */
  setCellValues(
    cells: { row: number; col: number; value: string | number | null }[],
  ): void {
    if (!this.model) return;
    const sheet = this.sheetIndex();
    for (const { row, col, value } of cells) {
      try {
        const input = value === null ? "" : String(value);
        this.model.setUserInput(sheet, row + 1, col + 1, input);
      } catch (error) {
        console.error(`Error setting cell (${row}, ${col}):`, error);
      }
    }
    this.model.evaluate();
    this.updateAllComputedValues();
  }

  /**
   * Rebuild the engine from the whole workbook: one IronCalc sheet per tab,
   * named like the tab, so formulas like =Data!A1 resolve. Use after loading
   * a workbook, a template or an imported file.
   */
  loadWorkbook(): void {
    if (!this.initialized) return;
    const workbook = store.getWorkbook();
    this.model = new Model("EuroSheets", "en", "UTC", "en");
    this.dateKinds.clear();
    workbook.sheets.forEach((sheet, index) => {
      if (index > 0) this.model!.newSheet();
      try {
        this.model!.renameSheet(index, sheet.name);
      } catch (error) {
        console.warn(`Sheet name "${sheet.name}" not usable in formulas`);
      }
    });
    this.applyNames();
    workbook.sheets.forEach((sheet, index) => {
      sheet.cells.forEach((cell, key) => {
        const input = cell.formula ?? cell.value;
        if (input === null || input === undefined) return;
        const { row, col } = parseCellKey(key);
        try {
          this.model!.setUserInput(index, row + 1, col + 1, String(input));
        } catch (error) {
          console.error(`Error loading cell ${sheet.name}!${key}:`, error);
        }
      });
    });
    this.model.evaluate();
    this.updateAllComputedValues();
    store.refresh(false);
  }

  /** Give IronCalc the workbook's named ranges (Data > Named ranges). */
  private applyNames(): void {
    if (!this.model) return;
    for (const sheet of store.getWorkbook().sheets) {
      for (const { name, range } of sheet.names ?? []) {
        try {
          this.model.newDefinedName(name, null, nameFormula(sheet.name, range));
        } catch (error) {
          console.warn(`Named range "${name}" not usable in formulas`);
        }
      }
    }
  }

  /** Why IronCalc won't take a name for a range, or null if it will. */
  checkName(name: string, sheetName: string, range: CellRange): string | null {
    if (!this.model) return null;
    try {
      this.model.isValidDefinedName(name, null, nameFormula(sheetName, range));
      return null;
    } catch (error) {
      return String(error).replace(/^Error:\s*(Name:\s*)?/, "");
    }
  }

  /**
   * Rename a named range. IronCalc rewrites the formulas that use it, and
   * the store's formula text follows. The caller rebuilds the engine after.
   */
  renameName(oldName: string, newName: string): void {
    if (!this.model) return;
    const current = this.model
      .getDefinedNameList()
      .find(
        (n) =>
          n.name.toLowerCase() === oldName.toLowerCase() && n.scope == null,
      );
    if (!current) return;
    try {
      this.model.updateDefinedName(
        current.name,
        null,
        newName,
        null,
        current.formula,
      );
      this.model.evaluate();
      this.refreshFormulaText();
    } catch (error) {
      console.error(`Error renaming "${oldName}":`, error);
    }
  }

  /** Mirror a new tab added at the end of the workbook. */
  addSheet(name: string): void {
    if (!this.model) return;
    this.model.newSheet();
    const index = store.getWorkbook().sheets.length - 1;
    try {
      this.model.renameSheet(index, name);
    } catch (error) {
      console.warn(`Sheet name "${name}" not usable in formulas`);
    }
  }

  /**
   * Rename a tab. IronCalc rewrites formulas that point at it, so the
   * store's formula text is refreshed too. Returns an error message when
   * the name is not allowed.
   */
  renameSheet(sheetId: string, name: string): string | null {
    if (!this.model) return null;
    try {
      this.model.renameSheet(this.sheetIndex(sheetId), name);
    } catch (error) {
      return String(error).replace(/^Error:\s*/, "");
    }
    this.model.evaluate();
    this.refreshFormulaText();
    return null;
  }

  /** Remove a tab; formulas that pointed at it become #REF!. */
  deleteSheet(sheetId: string): void {
    if (!this.model) return;
    try {
      this.model.deleteSheet(this.sheetIndex(sheetId));
      this.model.evaluate();
    } catch (error) {
      console.error("Error deleting sheet:", error);
    }
  }

  private refreshFormulaText(): void {
    if (!this.model) return;
    store.getWorkbook().sheets.forEach((sheet, index) => {
      sheet.cells.forEach((cell, key) => {
        if (!cell.formula) return;
        const { row, col } = parseCellKey(key);
        const text = this.model!.getCellContent(index, row + 1, col + 1);
        if (text.startsWith("=")) cell.formula = text;
      });
    });
  }

  updateAllComputedValues(): void {
    if (!this.model) return;
    this.solveCircular();

    store.getWorkbook().sheets.forEach((sheet) => {
      sheet.cells.forEach((cell, key) => {
        if (cell.formula) {
          const { row, col } = parseCellKey(key);
          cell.computedValue = this.getComputedValue(row, col, sheet.id);
        }
      });
    });
  }

  // Get the computed/formatted value of a cell (active sheet by default)
  getComputedValue(
    row: number,
    col: number,
    sheetId?: string,
  ): string | number | null {
    if (!this.model) return null;

    const ironRow = row + 1;
    const ironCol = col + 1;
    const sheet = this.sheetIndex(sheetId);

    try {
      const formatted = this.model.getFormattedCellValue(
        sheet,
        ironRow,
        ironCol,
      );

      // Return formatted value (IronCalc returns #ERROR!, #REF!, #DIV/0! etc for errors)
      if (!formatted) return null;

      // Check if it's an error value
      if (formatted.startsWith("#")) {
        // A circular formula in a workbook that iterates: its last value
        const key = this.dateKey(row, col, sheetId);
        if (
          formatted === "#CIRC!" &&
          store.getWorkbook().iterativeCalc &&
          this.circular.has(key)
        )
          return this.circular.get(key)!;
        return formatted; // Return error string as-is
      }

      // IronCalc formats date results itself ("10/29/2026"). Turn them back
      // into serial numbers so they display in the user's locale and stay
      // usable in further maths.
      const key = this.dateKey(row, col, sheetId);
      // Cell type 1 is a number: text results (e.g. TEXT()) stay text
      const isNumber = this.model.getCellType(sheet, ironRow, ironCol) === 1;
      const asDate =
        isNumber && /\d[/:]/.test(formatted)
          ? parseDateInput(formatted, "en-US")
          : null;
      if (asDate) {
        this.dateKinds.set(key, asDate.kind);
        return asDate.serial;
      }
      this.dateKinds.delete(key);

      // Try to parse as number if it looks like one
      if (!isNaN(Number(formatted)) && formatted.trim() !== "") {
        return Number(formatted);
      }

      return formatted;
    } catch (error) {
      console.error(`Error getting cell value (${row}, ${col}):`, error);
      return "#ERROR!";
    }
  }

  /**
   * A formula's value as the file last saved it: where iterating its
   * circular formulas starts, as Excel does when it opens the file.
   */
  seedValue(sheetId: string, row: number, col: number, value: number): void {
    this.circular.set(this.dateKey(row, col, sheetId), value);
  }

  /**
   * Work out the workbook's circular formulas the way Excel's iterative
   * calculation does (iterate.ts), when the workbook turns it on. The
   * engine is left as it was; the results are kept for getComputedValue.
   */
  private solveCircular(): void {
    const model = this.model;
    const calc = store.getWorkbook().iterativeCalc;
    // Not iterating (yet: a file being opened sets it once all its sheets
    // are in): keep the values the file saved for when it does
    if (!model || !calc) return;
    type Loop = LoopCell & {
      key: string;
      formula: string;
      /** Scratch row of a held cell's formula copy */
      scratch?: number;
      value: string | number | null;
    };
    const tabs = store.getWorkbook().sheets;
    const sheetIndex = (name: string) => {
      const i = tabs.findIndex(
        (t) => t.name.toLowerCase() === name.toLowerCase(),
      );
      return i < 0 ? undefined : i;
    };
    const isLoop = (l: { sheet: number; row: number; col: number }) =>
      model.getFormattedCellValue(l.sheet, l.row + 1, l.col + 1) === "#CIRC!";
    const loops: Loop[] = [];
    tabs.forEach((tab, sheet) => {
      tab.cells.forEach((cell, cellKey) => {
        if (!cell.formula) return;
        const { row, col } = parseCellKey(cellKey);
        if (!isLoop({ sheet, row, col })) return;
        const key = this.dateKey(row, col, tab.id);
        const previous = this.circular.get(key);
        const formula = model.getCellContent(sheet, row + 1, col + 1);
        loops.push({
          key,
          sheet,
          row,
          col,
          formula,
          areas: areasOf(this.getFormulaTokens(formula), sheet, sheetIndex),
          value: typeof previous === "number" ? previous : 0,
        });
      });
    });
    this.circular.clear();
    if (!loops.length) return;

    const input = (v: string | number | null) =>
      v === null ? "" : typeof v === "number" ? String(v) : v;
    const scratchRows = new Map<number, number>();
    const set = (sheet: number, row: number, col: number, text: string) =>
      model.setUserInput(sheet, row + 1, col + 1, text);
    const held: Loop[] = [];
    // Hold a cell at its value, its formula worked out in a scratch cell
    const hold = (loop: Loop) => {
      const copy = absoluteFormula(
        loop.formula,
        this.getFormulaTokens(loop.formula),
      );
      if (!copy || loop.scratch !== undefined) return;
      const used = scratchRows.get(loop.sheet) ?? 0;
      scratchRows.set(loop.sheet, used + 1);
      loop.scratch = SCRATCH_LAST_ROW - used;
      set(loop.sheet, loop.scratch, SCRATCH_COL, copy);
      set(loop.sheet, loop.row, loop.col, input(loop.value));
      held.push(loop);
    };
    // Each input would recalculate the workbook: only evaluate() does here
    model.pauseEvaluation();
    try {
      for (const i of loopBreakers(loops)) hold(loops[i]!);
      model.evaluate();
      // Loops the references didn't show (through names): hold those too
      for (let round = 0; round < 5; round++) {
        const left = loops.filter((l) => l.scratch === undefined && isLoop(l));
        if (!left.length) break;
        const before = held.length;
        for (const i of loopBreakers(left)) hold(left[i]!);
        if (held.length === before) left.forEach(hold);
        if (held.length === before) break;
        model.evaluate();
      }
      for (let pass = 0; pass < calc.count; pass++) {
        let moved = 0;
        for (const loop of held) {
          const next = this.readRaw(loop.sheet, loop.scratch!, SCRATCH_COL);
          moved = Math.max(moved, change(loop.value, next));
          loop.value = next;
          set(loop.sheet, loop.row, loop.col, input(next));
        }
        model.evaluate();
        if (moved <= calc.delta) break;
      }
      // The held cells' values, and the rest of the loops worked out from them
      for (const loop of loops) {
        const value =
          loop.scratch !== undefined
            ? loop.value
            : this.readRaw(loop.sheet, loop.row, loop.col);
        this.circular.set(loop.key, value);
      }
    } catch (error) {
      console.error("Iterative calculation failed:", error);
    } finally {
      // Put the formulas back and clear the scratch cells
      for (const loop of held) {
        try {
          set(loop.sheet, loop.row, loop.col, loop.formula);
        } catch {
          // Leave the cell as it is
        }
      }
      for (const [sheet, count] of scratchRows)
        model.rangeClearContents(
          sheet,
          SCRATCH_LAST_ROW - count + 2,
          SCRATCH_COL + 1,
          SCRATCH_LAST_ROW + 1,
          SCRATCH_COL + 1,
        );
      model.resumeEvaluation();
      model.evaluate();
    }
  }

  /** A cell's value as a number when it is one (dates as serials). */
  private readRaw(
    sheet: number,
    row: number,
    col: number,
  ): string | number | null {
    const model = this.model!;
    const formatted = model.getFormattedCellValue(sheet, row + 1, col + 1);
    if (!formatted) return null;
    if (model.getCellType(sheet, row + 1, col + 1) !== 1) return formatted;
    const asDate = /\d[/:]/.test(formatted)
      ? parseDateInput(formatted, "en-US")
      : null;
    if (asDate) return asDate.serial;
    const n = Number(formatted);
    return Number.isNaN(n) ? formatted : n;
  }

  // Check if a value is a formula error
  isErrorValue(value: string | number | null | undefined): boolean {
    return isErrorValue(value);
  }

  // Validate a formula and return error info if invalid
  // Note: Missing closing parentheses are allowed (we auto-close them on commit)
  // errorType "INCOMPLETE" means the formula is still being typed ("=", "=A1+")
  validateFormula(formula: string): {
    valid: boolean;
    error?: string;
    errorType?: string;
  } {
    if (!formula.startsWith("=")) {
      return { valid: true };
    }

    // Basic syntax checks
    const content = formula.substring(1);

    // Check for empty formula
    if (content.trim() === "") {
      return {
        valid: false,
        error: "Formula is empty",
        errorType: "INCOMPLETE",
      };
    }

    // Check for too many closing parentheses (can't auto-fix)
    let parenCount = 0;
    for (const char of content) {
      if (char === "(") parenCount++;
      if (char === ")") parenCount--;
      if (parenCount < 0) {
        return {
          valid: false,
          error: "Unmatched closing parenthesis",
          errorType: "SYNTAX",
        };
      }
    }
    // Missing closing parens are OK - we auto-close them on Enter

    // Check for trailing operators
    if (/[+\-*\/^&]$/.test(content.trim())) {
      return {
        valid: false,
        error: "Formula ends with an operator",
        errorType: "INCOMPLETE",
      };
    }

    // Check for double operators (but allow -- for negation)
    if (/[+*\/^&]{2,}/.test(content)) {
      return {
        valid: false,
        error: "Invalid operator sequence",
        errorType: "SYNTAX",
      };
    }

    // Use IronCalc's tokenizer for deeper validation
    try {
      const tokens = getTokens(formula);
      // Check for illegal tokens
      for (const token of tokens) {
        if (token.token === "Illegal") {
          return {
            valid: false,
            error: "Invalid character in formula",
            errorType: "SYNTAX",
          };
        }
      }
    } catch (error) {
      return {
        valid: false,
        error: "Invalid formula syntax",
        errorType: "SYNTAX",
      };
    }

    return { valid: true };
  }

  // Get a user-friendly error message for an error value
  getErrorDescription(errorValue: string): string {
    const errorDescriptions: Record<string, string> = {
      "#DIV/0!": "Division by zero. Check that the divisor is not zero.",
      "#VALUE!":
        "Wrong type of argument. Check that all values are the correct type.",
      "#REF!":
        "Invalid cell reference. A referenced cell may have been deleted.",
      "#NAME?":
        "Unrecognized formula name. Check the spelling of the function.",
      "#NUM!":
        "Invalid numeric value. The number is too large, small, or invalid.",
      "#N/A": "Value not available. The lookup value was not found.",
      "#NULL!": "Incorrect range operator. Check the intersection of ranges.",
      "#ERROR!": "General error. Check the formula syntax.",
      "#CIRC!": "Circular reference detected. The formula refers to itself.",
      "#SPILL!":
        "Spill range is blocked. Clear the cells where results should appear.",
      "#CALC!": "Calculation error. The formula cannot be computed.",
    };

    return (
      errorDescriptions[errorValue] ||
      "Unknown error. Check the formula syntax."
    );
  }

  // Get the raw cell content (formula or value)
  getCellContent(row: number, col: number): string {
    if (!this.model) return "";

    const ironRow = row + 1;
    const ironCol = col + 1;

    try {
      return this.model.getCellContent(this.sheetIndex(), ironRow, ironCol);
    } catch (error) {
      return "";
    }
  }

  // Clear a cell
  clearCell(row: number, col: number): void {
    if (!this.model) return;

    const ironRow = row + 1;
    const ironCol = col + 1;

    try {
      const sheet = this.sheetIndex();
      this.model.rangeClearContents(sheet, ironRow, ironCol, ironRow, ironCol);
      this.model.evaluate();
    } catch (error) {
      console.error(`Error clearing cell (${row}, ${col}):`, error);
    }
  }

  /**
   * Evaluate a formula that is still being edited, for the live result
   * preview. Runs in a scratch cell at the far corner of the sheet, closes
   * open parentheses like commit does, and returns null when the formula is
   * unfinished.
   */
  previewFormula(formula: string): string | null {
    if (!this.model || !formula.startsWith("=")) return null;
    if (!this.validateFormula(formula).valid) return null;
    let open = 0;
    for (const ch of formula) {
      if (ch === "(") open++;
      if (ch === ")") open--;
    }
    const closed = formula + ")".repeat(Math.max(0, open));
    const [row, col] = [1_048_575, 16_383];
    const sheet = this.sheetIndex();
    try {
      this.model.setUserInput(sheet, row + 1, col + 1, closed);
      this.model.evaluate();
      const value = this.getComputedValue(row, col);
      const kind = this.getDateKind(row, col);
      this.dateKinds.delete(this.dateKey(row, col));
      return this.formatValue(value, kind);
    } catch {
      return null;
    } finally {
      try {
        this.model.rangeClearContents(
          sheet,
          row + 1,
          col + 1,
          row + 1,
          col + 1,
        );
        this.model.evaluate();
      } catch {
        // Nothing to clean up
      }
    }
  }

  // Date/time kind of a formula result, when its function returns a date
  getDateKind(
    row: number,
    col: number,
    sheetId?: string,
  ): DateKind | undefined {
    return this.dateKinds.get(this.dateKey(row, col, sheetId));
  }

  private dateKey(row: number, col: number, sheetId?: string): string {
    return `${sheetId ?? store.getWorkbook().activeSheetId}:${row},${col}`;
  }

  // Format a value for display
  // With `fill`, an Excel format's "*x" leaves a fill mark (FILL_MARK) for
  // the grid to spread the text across the cell
  formatValue(
    value: string | number | null | undefined,
    numberFormat?: string,
    options: { fill?: boolean } = {},
  ): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "object" && "value" in value) {
      // Handle error objects
      return String((value as any).value || "#ERROR");
    }
    if (typeof value === "number") {
      if (isDateFormat(numberFormat)) {
        return formatSerial(value, numberFormat, localeStore.getLocale());
      }
      // A format code from an Excel file
      if (isExcelFormat(numberFormat)) {
        return formatExcelNumber(
          value,
          excelCode(numberFormat!),
          localeStore.getLocale(),
          options,
        );
      }
      // Apply number format if specified
      if (numberFormat === "currency") {
        return localeStore.formatCurrency(value);
      }
      if (numberFormat === "percent") {
        return localeStore.formatPercent(value);
      }
      if (numberFormat === "decimal2") {
        return localeStore.formatNumber(value, { decimals: 2 });
      }
      // Check if format specifies decimal places (e.g., 'decimal:3')
      if (numberFormat?.startsWith("decimal:")) {
        const decimals = parseInt(numberFormat.split(":")[1], 10);
        return localeStore.formatNumber(value, { decimals });
      }
      if (Number.isInteger(value)) {
        return localeStore.formatNumber(value, { decimals: 0 });
      }
      // Default: use locale decimal setting but trim trailing zeros
      const formatted = localeStore.formatNumber(value);
      // Remove trailing zeros after decimal point but keep locale formatting
      return formatted.replace(/([,.])\d*?0+$/, (match) => {
        const cleaned = match.replace(/0+$/, "");
        return cleaned.length === 1 ? "" : cleaned;
      });
    }
    return String(value);
  }

  // Get tokens for formula syntax highlighting
  // This is a built-in IronCalc feature!
  getFormulaTokens(formula: string): MarkedToken[] {
    if (!formula.startsWith("=")) return [];
    try {
      return getTokens(formula);
    } catch (error) {
      console.error("Error tokenizing formula:", error);
      return [];
    }
  }
}

export const formulaEngine = new FormulaEngine();

// Initialize asynchronously (WASM needs to load)
formulaEngine.initialize().catch(console.error);

// Export the MarkedToken type for use in other files
export type { MarkedToken };
