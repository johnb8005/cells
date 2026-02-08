import * as XLSX from 'xlsx';
import { store } from './store';
import { colToLetter } from './types';

export function exportToXlsx(filename: string = 'spreadsheet.xlsx'): void {
  const sheet = store.getActiveSheet();
  if (!sheet) {
    console.error('No active sheet');
    return;
  }

  // Create workbook and worksheet
  const wb = XLSX.utils.book_new();

  // Build data array from cells
  const data: any[][] = [];
  let maxRow = 0;
  let maxCol = 0;

  // Find the extent of the data
  sheet.cells.forEach((cell, key) => {
    const [rowStr, colStr] = key.split(',');
    const row = parseInt(rowStr, 10);
    const col = parseInt(colStr, 10);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  });

  // Initialize empty grid
  for (let r = 0; r <= maxRow; r++) {
    data[r] = [];
    for (let c = 0; c <= maxCol; c++) {
      data[r][c] = '';
    }
  }

  // Fill in cell values
  sheet.cells.forEach((cell, key) => {
    const [rowStr, colStr] = key.split(',');
    const row = parseInt(rowStr, 10);
    const col = parseInt(colStr, 10);

    // Use formula if present, otherwise use value
    if (cell.formula) {
      data[row][col] = cell.formula;
    } else if (cell.value !== null && cell.value !== undefined) {
      data[row][col] = cell.value;
    }
  });

  // Create worksheet from data
  const ws = XLSX.utils.aoa_to_sheet(data);

  // Add cell formatting
  sheet.cells.forEach((cell, key) => {
    const [rowStr, colStr] = key.split(',');
    const row = parseInt(rowStr, 10);
    const col = parseInt(colStr, 10);
    const cellRef = colToLetter(col) + (row + 1);

    if (ws[cellRef] && cell.format) {
      // XLSX.js style format
      ws[cellRef].s = {};

      if (cell.format.bold || cell.format.italic) {
        ws[cellRef].s.font = {
          bold: cell.format.bold || false,
          italic: cell.format.italic || false,
        };
      }

      if (cell.format.backgroundColor) {
        ws[cellRef].s.fill = {
          fgColor: { rgb: cell.format.backgroundColor.replace('#', '') },
        };
      }

      if (cell.format.textColor) {
        ws[cellRef].s.font = {
          ...ws[cellRef].s.font,
          color: { rgb: cell.format.textColor.replace('#', '') },
        };
      }
    }
  });

  // Set column widths
  const colWidths: XLSX.ColInfo[] = [];
  for (let c = 0; c <= maxCol; c++) {
    const width = store.getColumnWidth(c);
    colWidths.push({ wch: Math.round(width / 7) }); // Convert px to character width
  }
  ws['!cols'] = colWidths;

  // Add worksheet to workbook
  XLSX.utils.book_append_sheet(wb, ws, sheet.name);

  // Generate and download file
  XLSX.writeFile(wb, filename);
  console.log(`Exported to ${filename}`);
}

export function importFromXlsx(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });

        // Get first sheet
        const sheetName = wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];

        // Clear current data
        store.clearAllCells();

        // Get range
        const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');

        // Import cells
        for (let row = range.s.r; row <= range.e.r; row++) {
          for (let col = range.s.c; col <= range.e.c; col++) {
            const cellRef = XLSX.utils.encode_cell({ r: row, c: col });
            const cell = ws[cellRef];

            if (cell) {
              const value = cell.f ? `=${cell.f}` : cell.v;
              if (value !== undefined && value !== null && value !== '') {
                store.setCell(row, col, value);
              }
            }
          }
        }

        console.log(`Imported ${sheetName}`);
        resolve();
      } catch (error) {
        console.error('Error importing XLSX:', error);
        reject(error);
      }
    };

    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}
