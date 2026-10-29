import { Cell, CellFormat, cellKey } from "../engine/types";

export interface Template {
  id: string;
  name: string;
  description: string;
  icon: string;
  cells: Array<{
    row: number;
    col: number;
    value: string | number | null;
    formula?: string;
    format?: Partial<CellFormat>;
  }>;
  columnWidths?: Map<number, number>;
}

const headerFormat: Partial<CellFormat> = {
  bold: true,
  backgroundColor: "#1e40af",
  textColor: "#ffffff",
};

const subHeaderFormat: Partial<CellFormat> = {
  bold: true,
  backgroundColor: "#e5e7eb",
};

const currencyFormat: Partial<CellFormat> = {
  textColor: "#059669",
};

const totalFormat: Partial<CellFormat> = {
  bold: true,
  backgroundColor: "#fef3c7",
};

export const templates: Template[] = [
  // Budget Template
  {
    id: "budget",
    name: "Monthly Budget",
    description: "Track income and expenses",
    icon: "💰",
    cells: [
      {
        row: 0,
        col: 0,
        value: "Monthly Budget",
        format: { ...headerFormat, bold: true },
      },
      { row: 0, col: 1, value: "", format: headerFormat },
      { row: 0, col: 2, value: "", format: headerFormat },

      { row: 2, col: 0, value: "INCOME", format: subHeaderFormat },
      { row: 2, col: 1, value: "Planned", format: subHeaderFormat },
      { row: 2, col: 2, value: "Actual", format: subHeaderFormat },

      { row: 3, col: 0, value: "Salary" },
      { row: 3, col: 1, value: 5000, format: currencyFormat },
      { row: 3, col: 2, value: 5000, format: currencyFormat },

      { row: 4, col: 0, value: "Freelance" },
      { row: 4, col: 1, value: 500, format: currencyFormat },
      { row: 4, col: 2, value: 750, format: currencyFormat },

      { row: 5, col: 0, value: "Other" },
      { row: 5, col: 1, value: 0, format: currencyFormat },
      { row: 5, col: 2, value: 100, format: currencyFormat },

      { row: 6, col: 0, value: "Total Income", format: totalFormat },
      {
        row: 6,
        col: 1,
        value: null,
        formula: "=SUM(B4:B6)",
        format: totalFormat,
      },
      {
        row: 6,
        col: 2,
        value: null,
        formula: "=SUM(C4:C6)",
        format: totalFormat,
      },

      { row: 8, col: 0, value: "EXPENSES", format: subHeaderFormat },
      { row: 8, col: 1, value: "Planned", format: subHeaderFormat },
      { row: 8, col: 2, value: "Actual", format: subHeaderFormat },

      { row: 9, col: 0, value: "Rent/Mortgage" },
      { row: 9, col: 1, value: 1500 },
      { row: 9, col: 2, value: 1500 },

      { row: 10, col: 0, value: "Utilities" },
      { row: 10, col: 1, value: 200 },
      { row: 10, col: 2, value: 185 },

      { row: 11, col: 0, value: "Groceries" },
      { row: 11, col: 1, value: 600 },
      { row: 11, col: 2, value: 650 },

      { row: 12, col: 0, value: "Transportation" },
      { row: 12, col: 1, value: 300 },
      { row: 12, col: 2, value: 280 },

      { row: 13, col: 0, value: "Entertainment" },
      { row: 13, col: 1, value: 200 },
      { row: 13, col: 2, value: 350 },

      { row: 14, col: 0, value: "Total Expenses", format: totalFormat },
      {
        row: 14,
        col: 1,
        value: null,
        formula: "=SUM(B10:B14)",
        format: totalFormat,
      },
      {
        row: 14,
        col: 2,
        value: null,
        formula: "=SUM(C10:C14)",
        format: totalFormat,
      },

      {
        row: 16,
        col: 0,
        value: "BALANCE",
        format: { bold: true, backgroundColor: "#dcfce7" },
      },
      {
        row: 16,
        col: 1,
        value: null,
        formula: "=B7-B15",
        format: { bold: true, backgroundColor: "#dcfce7" },
      },
      {
        row: 16,
        col: 2,
        value: null,
        formula: "=C7-C15",
        format: { bold: true, backgroundColor: "#dcfce7" },
      },
    ],
    columnWidths: new Map([
      [0, 150],
      [1, 100],
      [2, 100],
    ]),
  },

  // Expenses Template
  {
    id: "expenses",
    name: "Expense Tracker",
    description: "Log and categorize expenses",
    icon: "🧾",
    cells: [
      { row: 0, col: 0, value: "Expense Tracker", format: headerFormat },
      { row: 0, col: 1, value: "", format: headerFormat },
      { row: 0, col: 2, value: "", format: headerFormat },
      { row: 0, col: 3, value: "", format: headerFormat },
      { row: 0, col: 4, value: "", format: headerFormat },

      { row: 2, col: 0, value: "Date", format: subHeaderFormat },
      { row: 2, col: 1, value: "Description", format: subHeaderFormat },
      { row: 2, col: 2, value: "Category", format: subHeaderFormat },
      { row: 2, col: 3, value: "Amount", format: subHeaderFormat },
      { row: 2, col: 4, value: "Payment Method", format: subHeaderFormat },

      { row: 3, col: 0, value: "2025-01-15" },
      { row: 3, col: 1, value: "Grocery shopping" },
      { row: 3, col: 2, value: "Food" },
      { row: 3, col: 3, value: 85.5 },
      { row: 3, col: 4, value: "Card" },

      { row: 4, col: 0, value: "2025-01-16" },
      { row: 4, col: 1, value: "Gas station" },
      { row: 4, col: 2, value: "Transport" },
      { row: 4, col: 3, value: 45.0 },
      { row: 4, col: 4, value: "Card" },

      { row: 5, col: 0, value: "2025-01-17" },
      { row: 5, col: 1, value: "Restaurant dinner" },
      { row: 5, col: 2, value: "Food" },
      { row: 5, col: 3, value: 62.3 },
      { row: 5, col: 4, value: "Cash" },

      { row: 6, col: 0, value: "2025-01-18" },
      { row: 6, col: 1, value: "Internet bill" },
      { row: 6, col: 2, value: "Utilities" },
      { row: 6, col: 3, value: 49.99 },
      { row: 6, col: 4, value: "Auto-pay" },

      { row: 7, col: 0, value: "2025-01-19" },
      { row: 7, col: 1, value: "Movie tickets" },
      { row: 7, col: 2, value: "Entertainment" },
      { row: 7, col: 3, value: 28.0 },
      { row: 7, col: 4, value: "Card" },

      { row: 9, col: 2, value: "TOTAL", format: totalFormat },
      {
        row: 9,
        col: 3,
        value: null,
        formula: "=SUM(D4:D8)",
        format: totalFormat,
      },
    ],
    columnWidths: new Map([
      [0, 100],
      [1, 180],
      [2, 100],
      [3, 80],
      [4, 120],
    ]),
  },

  // Inventory Template
  {
    id: "inventory",
    name: "Inventory List",
    description: "Track stock and products",
    icon: "📦",
    cells: [
      { row: 0, col: 0, value: "Inventory Management", format: headerFormat },
      { row: 0, col: 1, value: "", format: headerFormat },
      { row: 0, col: 2, value: "", format: headerFormat },
      { row: 0, col: 3, value: "", format: headerFormat },
      { row: 0, col: 4, value: "", format: headerFormat },
      { row: 0, col: 5, value: "", format: headerFormat },

      { row: 2, col: 0, value: "SKU", format: subHeaderFormat },
      { row: 2, col: 1, value: "Product Name", format: subHeaderFormat },
      { row: 2, col: 2, value: "Category", format: subHeaderFormat },
      { row: 2, col: 3, value: "Qty", format: subHeaderFormat },
      { row: 2, col: 4, value: "Unit Price", format: subHeaderFormat },
      { row: 2, col: 5, value: "Total Value", format: subHeaderFormat },

      { row: 3, col: 0, value: "SKU-001" },
      { row: 3, col: 1, value: "Wireless Mouse" },
      { row: 3, col: 2, value: "Electronics" },
      { row: 3, col: 3, value: 50 },
      { row: 3, col: 4, value: 25.99, format: currencyFormat },
      {
        row: 3,
        col: 5,
        value: null,
        formula: "=D4*E4",
        format: currencyFormat,
      },

      { row: 4, col: 0, value: "SKU-002" },
      { row: 4, col: 1, value: "USB-C Cable" },
      { row: 4, col: 2, value: "Electronics" },
      { row: 4, col: 3, value: 200 },
      { row: 4, col: 4, value: 8.99, format: currencyFormat },
      {
        row: 4,
        col: 5,
        value: null,
        formula: "=D5*E5",
        format: currencyFormat,
      },

      { row: 5, col: 0, value: "SKU-003" },
      { row: 5, col: 1, value: "Notebook A5" },
      { row: 5, col: 2, value: "Office" },
      { row: 5, col: 3, value: 150 },
      { row: 5, col: 4, value: 3.5, format: currencyFormat },
      {
        row: 5,
        col: 5,
        value: null,
        formula: "=D6*E6",
        format: currencyFormat,
      },

      { row: 6, col: 0, value: "SKU-004" },
      { row: 6, col: 1, value: "Desk Lamp" },
      { row: 6, col: 2, value: "Office" },
      { row: 6, col: 3, value: 30 },
      { row: 6, col: 4, value: 34.99, format: currencyFormat },
      {
        row: 6,
        col: 5,
        value: null,
        formula: "=D7*E7",
        format: currencyFormat,
      },

      { row: 7, col: 0, value: "SKU-005" },
      { row: 7, col: 1, value: "Keyboard Mechanical" },
      { row: 7, col: 2, value: "Electronics" },
      { row: 7, col: 3, value: 25 },
      { row: 7, col: 4, value: 79.99, format: currencyFormat },
      {
        row: 7,
        col: 5,
        value: null,
        formula: "=D8*E8",
        format: currencyFormat,
      },

      { row: 9, col: 3, value: "Total Units", format: subHeaderFormat },
      {
        row: 9,
        col: 4,
        value: null,
        formula: "=SUM(D4:D8)",
        format: { bold: true },
      },

      { row: 10, col: 3, value: "Total Value", format: totalFormat },
      { row: 10, col: 4, value: "", format: totalFormat },
      {
        row: 10,
        col: 5,
        value: null,
        formula: "=SUM(F4:F8)",
        format: totalFormat,
      },
    ],
    columnWidths: new Map([
      [0, 80],
      [1, 180],
      [2, 100],
      [3, 60],
      [4, 90],
      [5, 100],
    ]),
  },

  // Invoice Template
  {
    id: "invoice",
    name: "Invoice",
    description: "Professional invoice template",
    icon: "📄",
    cells: [
      {
        row: 0,
        col: 0,
        value: "INVOICE",
        format: { bold: true, textColor: "#1e40af" },
      },

      { row: 2, col: 0, value: "From:", format: { bold: true } },
      { row: 3, col: 0, value: "Your Company Name" },
      { row: 4, col: 0, value: "123 Business Street" },
      { row: 5, col: 0, value: "City, Country 12345" },

      { row: 2, col: 3, value: "Invoice #:", format: { bold: true } },
      { row: 2, col: 4, value: "INV-001" },
      { row: 3, col: 3, value: "Date:", format: { bold: true } },
      { row: 3, col: 4, value: "2025-01-20" },
      { row: 4, col: 3, value: "Due Date:", format: { bold: true } },
      { row: 4, col: 4, value: "2025-02-20" },

      { row: 7, col: 0, value: "Bill To:", format: { bold: true } },
      { row: 8, col: 0, value: "Client Company" },
      { row: 9, col: 0, value: "456 Client Avenue" },
      { row: 10, col: 0, value: "City, Country 67890" },

      { row: 12, col: 0, value: "Description", format: subHeaderFormat },
      { row: 12, col: 1, value: "", format: subHeaderFormat },
      { row: 12, col: 2, value: "Qty", format: subHeaderFormat },
      { row: 12, col: 3, value: "Rate", format: subHeaderFormat },
      { row: 12, col: 4, value: "Amount", format: subHeaderFormat },

      { row: 13, col: 0, value: "Consulting Services" },
      { row: 13, col: 2, value: 10 },
      { row: 13, col: 3, value: 150, format: currencyFormat },
      {
        row: 13,
        col: 4,
        value: null,
        formula: "=C14*D14",
        format: currencyFormat,
      },

      { row: 14, col: 0, value: "Development Work" },
      { row: 14, col: 2, value: 40 },
      { row: 14, col: 3, value: 100, format: currencyFormat },
      {
        row: 14,
        col: 4,
        value: null,
        formula: "=C15*D15",
        format: currencyFormat,
      },

      { row: 15, col: 0, value: "Design Services" },
      { row: 15, col: 2, value: 8 },
      { row: 15, col: 3, value: 120, format: currencyFormat },
      {
        row: 15,
        col: 4,
        value: null,
        formula: "=C16*D16",
        format: currencyFormat,
      },

      { row: 17, col: 3, value: "Subtotal", format: { bold: true } },
      {
        row: 17,
        col: 4,
        value: null,
        formula: "=SUM(E14:E16)",
        format: { bold: true },
      },

      { row: 18, col: 3, value: "Tax (20%)" },
      { row: 18, col: 4, value: null, formula: "=E18*0.2" },

      { row: 19, col: 3, value: "TOTAL", format: totalFormat },
      {
        row: 19,
        col: 4,
        value: null,
        formula: "=E18+E19",
        format: totalFormat,
      },

      {
        row: 22,
        col: 0,
        value: "Payment Terms: Net 30 days",
        format: { textColor: "#6b7280" },
      },
      {
        row: 23,
        col: 0,
        value: "Thank you for your business!",
        format: { textColor: "#6b7280" },
      },
    ],
    columnWidths: new Map([
      [0, 180],
      [1, 100],
      [2, 60],
      [3, 100],
      [4, 100],
    ]),
  },

  // Schedule Template
  {
    id: "schedule",
    name: "Weekly Schedule",
    description: "Plan your week",
    icon: "📅",
    cells: [
      { row: 0, col: 0, value: "Weekly Schedule", format: headerFormat },
      { row: 0, col: 1, value: "", format: headerFormat },
      { row: 0, col: 2, value: "", format: headerFormat },
      { row: 0, col: 3, value: "", format: headerFormat },
      { row: 0, col: 4, value: "", format: headerFormat },
      { row: 0, col: 5, value: "", format: headerFormat },
      { row: 0, col: 6, value: "", format: headerFormat },
      { row: 0, col: 7, value: "", format: headerFormat },

      { row: 2, col: 0, value: "Time", format: subHeaderFormat },
      { row: 2, col: 1, value: "Monday", format: subHeaderFormat },
      { row: 2, col: 2, value: "Tuesday", format: subHeaderFormat },
      { row: 2, col: 3, value: "Wednesday", format: subHeaderFormat },
      { row: 2, col: 4, value: "Thursday", format: subHeaderFormat },
      { row: 2, col: 5, value: "Friday", format: subHeaderFormat },
      {
        row: 2,
        col: 6,
        value: "Saturday",
        format: { ...subHeaderFormat, backgroundColor: "#dbeafe" },
      },
      {
        row: 2,
        col: 7,
        value: "Sunday",
        format: { ...subHeaderFormat, backgroundColor: "#dbeafe" },
      },

      { row: 3, col: 0, value: "08:00", format: { textColor: "#6b7280" } },
      { row: 3, col: 1, value: "Team standup" },
      { row: 3, col: 2, value: "Team standup" },
      { row: 3, col: 3, value: "Team standup" },
      { row: 3, col: 4, value: "Team standup" },
      { row: 3, col: 5, value: "Team standup" },

      { row: 4, col: 0, value: "09:00", format: { textColor: "#6b7280" } },
      { row: 4, col: 1, value: "Project work" },
      {
        row: 4,
        col: 2,
        value: "Client call",
        format: { backgroundColor: "#fef3c7" },
      },
      { row: 4, col: 3, value: "Project work" },
      {
        row: 4,
        col: 4,
        value: "Review meeting",
        format: { backgroundColor: "#fef3c7" },
      },
      { row: 4, col: 5, value: "Project work" },

      { row: 5, col: 0, value: "10:00", format: { textColor: "#6b7280" } },
      { row: 5, col: 1, value: "Project work" },
      { row: 5, col: 2, value: "Project work" },
      {
        row: 5,
        col: 3,
        value: "Training",
        format: { backgroundColor: "#dcfce7" },
      },
      { row: 5, col: 4, value: "Project work" },
      { row: 5, col: 5, value: "Project work" },

      { row: 6, col: 0, value: "11:00", format: { textColor: "#6b7280" } },
      { row: 6, col: 1, value: "Project work" },
      { row: 6, col: 2, value: "Project work" },
      {
        row: 6,
        col: 3,
        value: "Training",
        format: { backgroundColor: "#dcfce7" },
      },
      { row: 6, col: 4, value: "Project work" },
      {
        row: 6,
        col: 5,
        value: "Weekly review",
        format: { backgroundColor: "#fef3c7" },
      },

      { row: 7, col: 0, value: "12:00", format: { textColor: "#6b7280" } },
      {
        row: 7,
        col: 1,
        value: "Lunch",
        format: { backgroundColor: "#f3f4f6" },
      },
      {
        row: 7,
        col: 2,
        value: "Lunch",
        format: { backgroundColor: "#f3f4f6" },
      },
      {
        row: 7,
        col: 3,
        value: "Lunch",
        format: { backgroundColor: "#f3f4f6" },
      },
      {
        row: 7,
        col: 4,
        value: "Lunch",
        format: { backgroundColor: "#f3f4f6" },
      },
      {
        row: 7,
        col: 5,
        value: "Lunch",
        format: { backgroundColor: "#f3f4f6" },
      },

      { row: 8, col: 0, value: "13:00", format: { textColor: "#6b7280" } },
      {
        row: 8,
        col: 1,
        value: "Design review",
        format: { backgroundColor: "#fef3c7" },
      },
      { row: 8, col: 2, value: "Project work" },
      { row: 8, col: 3, value: "Project work" },
      { row: 8, col: 4, value: "Project work" },
      { row: 8, col: 5, value: "Project work" },

      { row: 9, col: 0, value: "14:00", format: { textColor: "#6b7280" } },
      { row: 9, col: 1, value: "Project work" },
      { row: 9, col: 2, value: "Project work" },
      {
        row: 9,
        col: 3,
        value: "1:1 meeting",
        format: { backgroundColor: "#dbeafe" },
      },
      { row: 9, col: 4, value: "Project work" },
      { row: 9, col: 5, value: "Documentation" },

      { row: 10, col: 0, value: "15:00", format: { textColor: "#6b7280" } },
      { row: 10, col: 1, value: "Project work" },
      {
        row: 10,
        col: 2,
        value: "Tech talk",
        format: { backgroundColor: "#dcfce7" },
      },
      { row: 10, col: 3, value: "Project work" },
      {
        row: 10,
        col: 4,
        value: "Sprint planning",
        format: { backgroundColor: "#fef3c7" },
      },
      { row: 10, col: 5, value: "Wrap up" },

      { row: 12, col: 0, value: "Legend:", format: { bold: true } },
      {
        row: 13,
        col: 0,
        value: "Meeting",
        format: { backgroundColor: "#fef3c7" },
      },
      {
        row: 14,
        col: 0,
        value: "Training",
        format: { backgroundColor: "#dcfce7" },
      },
      { row: 15, col: 0, value: "1:1", format: { backgroundColor: "#dbeafe" } },
    ],
    columnWidths: new Map([
      [0, 70],
      [1, 110],
      [2, 110],
      [3, 110],
      [4, 110],
      [5, 110],
      [6, 110],
      [7, 110],
    ]),
  },
];

export function getTemplateById(id: string): Template | undefined {
  return templates.find((t) => t.id === id);
}
