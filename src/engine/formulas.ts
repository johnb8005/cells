import init, { Model, getTokens, MarkedToken } from '@ironcalc/wasm';
import { store } from './store';
import { parseCellKey } from './types';
import { assetPath } from '../config';

class FormulaEngine {
  private model: Model | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        // Initialize WASM with the correct path (handles subdirectory deployments)
        await init(assetPath('wasm_bg.wasm'));
        // Create a new model with default settings
        // IronCalc uses 1-based indices for rows/columns
        // Locale format: "en", timezone: "UTC", language: "en"
        this.model = new Model('EuroSheets', 'en', 'UTC', 'en');
        this.initialized = true;
        console.log('IronCalc initialized successfully');
      } catch (error) {
        console.error('Failed to initialize IronCalc:', error);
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
      console.warn('IronCalc not initialized!');
      return;
    }

    const input = value === null ? '' : String(value);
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

      // Try to parse as number if it looks like one
      if (formatted && !isNaN(Number(formatted)) && formatted.trim() !== '') {
        return Number(formatted);
      }

      return formatted || null;
    } catch (error) {
      console.error(`Error getting cell value (${row}, ${col}):`, error);
      return null;
    }
  }

  // Get the raw cell content (formula or value)
  getCellContent(row: number, col: number): string {
    if (!this.model) return '';

    const ironRow = row + 1;
    const ironCol = col + 1;

    try {
      return this.model.getCellContent(0, ironRow, ironCol);
    } catch (error) {
      return '';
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

  // Format a value for display
  formatValue(value: string | number | null | undefined, numberFormat?: string): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object' && 'value' in value) {
      // Handle error objects
      return String((value as any).value || '#ERROR');
    }
    if (typeof value === 'number') {
      // Apply number format if specified
      if (numberFormat === 'currency') {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
      }
      if (numberFormat === 'percent') {
        return new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value / 100);
      }
      if (numberFormat === 'decimal2') {
        return value.toFixed(2);
      }
      if (Number.isInteger(value)) {
        return value.toString();
      }
      return value.toFixed(2).replace(/\.?0+$/, '');
    }
    return String(value);
  }

  // Get tokens for formula syntax highlighting
  // This is a built-in IronCalc feature!
  getFormulaTokens(formula: string): MarkedToken[] {
    if (!formula.startsWith('=')) return [];
    try {
      return getTokens(formula);
    } catch (error) {
      console.error('Error tokenizing formula:', error);
      return [];
    }
  }
}

export const formulaEngine = new FormulaEngine();

// Initialize asynchronously (WASM needs to load)
formulaEngine.initialize().catch(console.error);

// Export the MarkedToken type for use in other files
export type { MarkedToken };
