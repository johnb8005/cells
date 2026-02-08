import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import { store } from './store';
import { colToLetter, parseCellKey } from './types';
import { chartStore, type StoredChart } from '../charts/chartStore';
import type { ChartConfig } from '../charts/types';

// Map our chart types to ExcelJS chart types
function mapChartType(type: ChartConfig['type']): 'bar' | 'line' | 'pie' | 'area' | 'scatter' {
  switch (type) {
    case 'bar':
    case 'stacked-bar':
      return 'bar';
    case 'line':
      return 'line';
    case 'pie':
    case 'donut':
      return 'pie';
    case 'area':
    case 'stacked-area':
      return 'area';
    case 'scatter':
      return 'scatter';
    default:
      return 'bar';
  }
}

export async function exportToXlsxWithCharts(filename: string = 'spreadsheet.xlsx'): Promise<void> {
  const sheet = store.getActiveSheet();
  if (!sheet) {
    console.error('No active sheet');
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet(sheet.name);

  // Find data extent
  let maxRow = 0;
  let maxCol = 0;
  sheet.cells.forEach((_, key) => {
    const { row, col } = parseCellKey(key);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  });

  // Add cell data
  sheet.cells.forEach((cell, key) => {
    const { row, col } = parseCellKey(key);
    const excelRow = row + 1; // ExcelJS is 1-indexed
    const excelCol = col + 1;

    const wsCell = worksheet.getCell(excelRow, excelCol);

    if (cell.formula) {
      wsCell.value = { formula: cell.formula.substring(1) }; // Remove leading =
    } else if (cell.value !== null && cell.value !== undefined) {
      wsCell.value = cell.value;
    }

    // Apply formatting
    if (cell.format) {
      if (cell.format.bold || cell.format.italic || cell.format.underline || cell.format.textColor) {
        wsCell.font = {
          bold: cell.format.bold || false,
          italic: cell.format.italic || false,
          underline: cell.format.underline || false,
          color: cell.format.textColor ? { argb: cell.format.textColor.replace('#', 'FF') } : undefined,
        };
      }

      if (cell.format.backgroundColor) {
        wsCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: cell.format.backgroundColor.replace('#', 'FF') },
        };
      }

      if (cell.format.horizontalAlign) {
        wsCell.alignment = { horizontal: cell.format.horizontalAlign };
      }
    }
  });

  // Set column widths
  for (let c = 0; c <= maxCol; c++) {
    const width = store.getColumnWidth(c);
    worksheet.getColumn(c + 1).width = Math.round(width / 7);
  }

  // Get charts and store config for re-import
  const charts = chartStore.getChartsForSheet(sheet.id);

  // Store chart configs in a hidden metadata sheet for re-import
  // Note: ExcelJS community edition doesn't support native Excel charts,
  // so we store our config to recreate charts on re-import
  if (charts.length > 0) {
    const metaSheet = workbook.addWorksheet('_ChartConfig', { state: 'hidden' } as any);
    metaSheet.getCell('A1').value = JSON.stringify(charts);

    // Add a note about charts in the main sheet
    const noteRow = maxRow + 3;
    worksheet.getCell(noteRow, 1).value = `📊 This workbook contains ${charts.length} chart(s). Re-import into EuroSheets to view them.`;
    worksheet.getCell(noteRow, 1).font = { italic: true, color: { argb: 'FF666666' } };
  }

  // Generate and download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);

  console.log(`Exported to ${filename} with ${charts.length} chart configuration(s) saved`);
}

function findColumnIndex(columnName: string): number {
  const sheet = store.getActiveSheet();
  let result = -1;

  // Check first row for header matching column name
  sheet.cells.forEach((cell, key) => {
    const { row, col } = parseCellKey(key);
    if (row === 0) {
      const value = cell.computedValue ?? cell.value;
      if (String(value) === columnName) {
        result = col;
      }
    }
  });

  return result;
}

function getChartDataRange(config: ChartConfig, maxRow: number, maxCol: number): string | null {
  if (maxRow < 1) return null;
  return `A1:${colToLetter(maxCol)}${maxRow + 1}`;
}

// Original export function (without charts, for backwards compatibility)
export function exportToXlsx(filename: string = 'spreadsheet.xlsx'): void {
  const sheet = store.getActiveSheet();
  if (!sheet) {
    console.error('No active sheet');
    return;
  }

  // Check if there are charts - if so, use the new export
  const charts = chartStore.getChartsForSheet(sheet.id);
  if (charts.length > 0) {
    exportToXlsxWithCharts(filename);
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

export async function importFromXlsx(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = async (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);

        // Try ExcelJS first for chart support
        try {
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(data.buffer as ArrayBuffer);

          // Get first visible sheet
          let worksheet: ExcelJS.Worksheet | undefined;
          workbook.eachSheet((sheet) => {
            if (!worksheet && sheet.state !== 'hidden') {
              worksheet = sheet;
            }
          });

          if (!worksheet) {
            worksheet = workbook.worksheets[0];
          }

          // Clear current data
          store.clearAllCells();
          chartStore.clearCharts();

          // Import cells
          worksheet.eachRow((row, rowNumber) => {
            row.eachCell((cell, colNumber) => {
              const r = rowNumber - 1; // Convert to 0-indexed
              const c = colNumber - 1;

              let value: any;
              if (cell.formula) {
                value = '=' + cell.formula;
              } else if (cell.value !== null && cell.value !== undefined) {
                // Handle different cell value types
                if (typeof cell.value === 'object' && 'result' in cell.value) {
                  value = cell.value.result;
                } else if (typeof cell.value === 'object' && 'richText' in cell.value) {
                  value = (cell.value as any).richText.map((r: any) => r.text).join('');
                } else {
                  value = cell.value;
                }
              }

              if (value !== undefined && value !== null && value !== '') {
                store.setCell(r, c, value);
              }
            });
          });

          // Check for chart config in hidden sheet
          const metaSheet = workbook.getWorksheet('_ChartConfig');
          if (metaSheet) {
            const configCell = metaSheet.getCell('A1');
            if (configCell.value) {
              try {
                const charts = JSON.parse(String(configCell.value)) as StoredChart[];
                chartStore.fromJSON(charts);
                console.log(`Imported ${charts.length} chart(s)`);
              } catch (e) {
                console.warn('Failed to parse chart config:', e);
              }
            }
          }

          console.log(`Imported ${worksheet.name}`);
          resolve();
          return;
        } catch (excelJsError) {
          console.warn('ExcelJS import failed, falling back to xlsx:', excelJsError);
        }

        // Fallback to xlsx library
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
