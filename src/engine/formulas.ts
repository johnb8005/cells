import init, { Model, getTokens, MarkedToken } from "@ironcalc/wasm";
import { store } from "./store";
import { parseCellKey } from "./types";
import { assetPath } from "../config";
import { localeStore } from "./localeStore";
import { isErrorValue } from "./formulaUtils";
import {
  type DateKind,
  formatSerial,
  isDateFormat,
  parseDateInput,
} from "./dates";

class FormulaEngine {
  private model: Model | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  // Formula cells whose result IronCalc formats as a date (TODAY(), DATE()...)
  private dateKinds = new Map<string, DateKind>();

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

  // Set a cell value (formula or plain value)
  // Note: IronCalc uses 1-based row/column
  setCellValue(row: number, col: number, value: string | number | null): void {
    if (!this.model) {
      console.warn("IronCalc not initialized!");
      return;
    }

    const input = value === null ? "" : String(value);
    // IronCalc uses 1-based indices, our app uses 0-based
    const ironRow = row + 1;
    const ironCol = col + 1;

    console.log(`Setting cell (${row}, ${col}) to: ${input}`);

    try {
      this.model.setUserInput(0, ironRow, ironCol, input);
      this.model.evaluate();

      const computed = this.getComputedValue(row, col);
      console.log(`Cell (${row}, ${col}) computed value:`, computed);

      // Update all formula cells with new computed values
      this.updateAllComputedValues();
    } catch (error) {
      console.error(`Error setting cell (${row}, ${col}):`, error);
    }
  }

  updateAllComputedValues(): void {
    if (!this.model) return;

    const cells = store.getAllCells();
    cells.forEach((cell, key) => {
      if (cell.formula) {
        const { row, col } = parseCellKey(key);
        const computed = this.getComputedValue(row, col);
        cell.computedValue = computed;
      }
    });
  }

  // Get the computed/formatted value of a cell
  getComputedValue(row: number, col: number): string | number | null {
    if (!this.model) return null;

    const ironRow = row + 1;
    const ironCol = col + 1;

    try {
      const formatted = this.model.getFormattedCellValue(0, ironRow, ironCol);

      // Return formatted value (IronCalc returns #ERROR!, #REF!, #DIV/0! etc for errors)
      if (!formatted) return null;

      // Check if it's an error value
      if (formatted.startsWith("#")) {
        return formatted; // Return error string as-is
      }

      // IronCalc formats date results itself ("10/29/2026"). Turn them back
      // into serial numbers so they display in the user's locale and stay
      // usable in further maths.
      const key = `${row},${col}`;
      // Cell type 1 is a number: text results (e.g. TEXT()) stay text
      const isNumber = this.model.getCellType(0, ironRow, ironCol) === 1;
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
      return this.model.getCellContent(0, ironRow, ironCol);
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
      this.model.rangeClearContents(0, ironRow, ironCol, ironRow, ironCol);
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
    try {
      this.model.setUserInput(0, row + 1, col + 1, closed);
      this.model.evaluate();
      const value = this.getComputedValue(row, col);
      const kind = this.getDateKind(row, col);
      this.dateKinds.delete(`${row},${col}`);
      return this.formatValue(value, kind);
    } catch {
      return null;
    } finally {
      try {
        this.model.rangeClearContents(0, row + 1, col + 1, row + 1, col + 1);
        this.model.evaluate();
      } catch {
        // Nothing to clean up
      }
    }
  }

  // Date/time kind of a formula result, when its function returns a date
  getDateKind(row: number, col: number): DateKind | undefined {
    return this.dateKinds.get(`${row},${col}`);
  }

  // Format a value for display
  formatValue(
    value: string | number | null | undefined,
    numberFormat?: string,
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
