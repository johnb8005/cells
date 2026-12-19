"""Build financial-summary.docx: an accountant's quarterly summary for a client.

The public corpora the daily job can download from hold Word table style
tests (LibreOffice's tdf118812 and friends), not documents an accountant
sends, so this builds one the way a practice's Word report looks: tables in
Word's built-in table styles (a header row, banded rows, a bold first
column, a totals row), coloured lines, and the accountant's double rule
under a total. The firm and client are made up.

Run: python3 make_financial_summary.py (needs python-docx)
"""

import os

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

HERE = os.path.dirname(os.path.abspath(__file__))


def look(table, first_row=True, last_row=False, first_col=True, banded=True):
    """Which parts of the table style the table uses (Word's Table Design ticks)."""
    tbl_pr = table._tbl.tblPr
    for old in tbl_pr.findall(qn("w:tblLook")):
        tbl_pr.remove(old)
    el = OxmlElement("w:tblLook")
    el.set(qn("w:firstRow"), "1" if first_row else "0")
    el.set(qn("w:lastRow"), "1" if last_row else "0")
    el.set(qn("w:firstColumn"), "1" if first_col else "0")
    el.set(qn("w:lastColumn"), "0")
    el.set(qn("w:noHBand"), "0" if banded else "1")
    el.set(qn("w:noVBand"), "1")
    tbl_pr.append(el)


def cell_lines(cell, **sides):
    """A cell's own lines: side=(style, eighths of a point, colour)."""
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = OxmlElement("w:tcBorders")
    for side, (style, size, color) in sides.items():
        el = OxmlElement(f"w:{side}")
        el.set(qn("w:val"), style)
        el.set(qn("w:sz"), str(size))
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), color)
        borders.append(el)
    tc_pr.append(borders)


def right(cell):
    for p in cell.paragraphs:
        p.alignment = WD_ALIGN_PARAGRAPH.RIGHT


def fill(table, rows, money_from=1):
    for values in rows:
        cells = table.add_row().cells
        for i, (cell, text) in enumerate(zip(cells, values)):
            cell.text = text
            if i >= money_from:
                right(cell)


doc = Document()
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(10.5)
section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.left_margin = section.right_margin = Cm(2.2)
section.top_margin = section.bottom_margin = Cm(2)

doc.add_heading("Harbourside Bakery Ltd: quarterly summary, Q3 2026", level=1)
doc.add_paragraph(
    "Prepared by Fenwick & Lowe Chartered Accountants from the company's "
    "management accounts. Figures in £, unaudited."
)

doc.add_heading("Profit and loss", level=2)
pl = doc.add_table(rows=1, cols=4)
pl.style = "Medium Shading 1 Accent 1"
for cell, text in zip(pl.rows[0].cells, ["", "Q3 2026", "Q2 2026", "Change"]):
    cell.text = text
    right(cell)
fill(
    pl,
    [
        ("Sales", "184,320", "171,905", "+7.2%"),
        ("Cost of sales", "(88,474)", "(84,233)", "+5.0%"),
        ("Gross profit", "95,846", "87,672", "+9.3%"),
        ("Wages", "(41,210)", "(40,880)", "+0.8%"),
        ("Rent and rates", "(12,600)", "(12,600)", "0.0%"),
        ("Utilities", "(6,945)", "(5,310)", "+30.8%"),
        ("Operating profit", "35,091", "28,882", "+21.5%"),
    ],
)
look(pl, last_row=True)
pl.alignment = WD_TABLE_ALIGNMENT.CENTER

doc.add_heading("Cash position", level=2)
cash = doc.add_table(rows=1, cols=3)
cash.style = "Light List Accent 1"
for cell, text in zip(cash.rows[0].cells, ["Account", "Bank", "Balance 30 Sep"]):
    cell.text = text
fill(
    cash,
    [
        ("Current account", "Northbank", "48,215"),
        ("Deposit account", "Northbank", "60,000"),
        ("Card takings (in transit)", "PayFlow", "3,870"),
    ],
    money_from=2,
)
look(cash, first_col=False)

doc.add_heading("VAT return", level=2)
vat = doc.add_table(rows=1, cols=2)
vat.style = "Light Grid Accent 2"
for cell, text in zip(vat.rows[0].cells, ["Box", "Amount"]):
    cell.text = text
fill(
    vat,
    [
        ("1  VAT due on sales", "30,720"),
        ("4  VAT reclaimed on purchases", "(9,412)"),
        ("5  Net VAT to pay", "21,308"),
    ],
)
look(vat)
# The accountant's double rule under the amount to pay
total = vat.rows[-1].cells[1]
cell_lines(total, bottom=("double", 6, "000000"), top=("single", 8, "000000"))
for run in total.paragraphs[0].runs:
    run.bold = True

doc.add_heading("Actions", level=2)
todo = doc.add_table(rows=1, cols=3)
todo.style = "Table Grid"
for cell, text in zip(todo.rows[0].cells, ["Action", "Who", "By"]):
    cell.text = text
fill(
    todo,
    [
        ("Pay VAT for the quarter", "Client", "7 Nov 2026"),
        ("Review the utilities contract", "Client", "30 Nov 2026"),
        ("Prepare Q4 management accounts", "Fenwick & Lowe", "20 Jan 2027"),
    ],
    money_from=9,
)
look(todo, first_col=False, banded=False)
# A thick coloured line under the header row
for cell in todo.rows[0].cells:
    cell_lines(cell, bottom=("thick", 18, "2E75B6"))

doc.core_properties.author = "Fenwick & Lowe"
doc.core_properties.title = "Quarterly summary"
doc.save(os.path.join(HERE, "financial-summary.docx"))
