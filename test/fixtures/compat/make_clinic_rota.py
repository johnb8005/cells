"""Build clinic-rota.xlsx: a GP practice's weekly clinic rota and vaccine
fridge temperature log, laid out the way practices keep them in Excel.

No suitable real-world clinical workbook with a licence that allows a copy
was reachable from the daily job's sources (Apache POI, LibreOffice,
template repositories on GitHub), so this script writes one. It has roles,
not people: no personal data.

    python3 make_clinic_rota.py clinic-rota.xlsx
"""

import sys
from datetime import date, datetime, time, timedelta

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

thin = Side(style="thin", color="9AA5B1")
box = Border(left=thin, right=thin, top=thin, bottom=thin)
head_fill = PatternFill("solid", fgColor="1F4E79")
head_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
roles = {
    "GP": "DDEBF7",
    "Nurse": "E2EFDA",
    "HCA": "FFF2CC",
    "Pharmacist": "FCE4D6",
}

wb = Workbook()

# ---- Weekly rota ----
ws = wb.active
ws.title = "Rota"
ws["A1"] = "Riverside Medical Practice: clinic rota"
ws["A1"].font = Font(name="Calibri", size=16, bold=True, color="1F4E79")
ws.merge_cells("A1:G1")
ws["A2"] = "Week beginning"
ws["C2"] = date(2026, 3, 2)
ws["C2"].number_format = "dddd d mmmm yyyy"
ws["C2"].font = Font(name="Calibri", bold=True)
ws.merge_cells("C2:E2")

ws.append([])
header = ["Session", "Time"] + [
    date(2026, 3, 2) + timedelta(days=d) for d in range(5)
]
ws.append(header)
for c, cell in enumerate(ws[4], 1):
    cell.fill = head_fill
    cell.font = head_font
    cell.border = box
    cell.alignment = Alignment(horizontal="center", vertical="center")
    if c > 2:
        cell.number_format = "ddd d mmm"
ws.row_dimensions[4].height = 22

sessions = [
    ("Morning surgery", time(8, 30), time(12, 0)),
    ("Morning surgery", time(8, 30), time(12, 0)),
    ("Baby clinic", time(9, 0), time(11, 30)),
    ("Bloods", time(8, 0), time(10, 30)),
    ("Medication reviews", time(10, 0), time(12, 0)),
    ("Afternoon surgery", time(14, 0), time(18, 0)),
    ("Afternoon surgery", time(14, 0), time(18, 0)),
    ("Chronic disease clinic", time(14, 0), time(17, 0)),
    ("Extended hours", time(18, 30), time(20, 0)),
]
rota = [
    ["GP", "GP", "GP", "GP", "GP"],
    ["GP", "GP", "GP", "GP", "GP"],
    ["Nurse", "", "Nurse", "", "Nurse"],
    ["HCA", "HCA", "HCA", "HCA", "HCA"],
    ["Pharmacist", "", "Pharmacist", "", ""],
    ["GP", "GP", "GP", "GP", "GP"],
    ["GP", "", "GP", "", "GP"],
    ["Nurse", "Nurse", "", "Nurse", ""],
    ["", "GP", "", "GP", ""],
]
for (name, start, end), who in zip(sessions, rota):
    ws.append([name, f"{start:%H:%M}–{end:%H:%M}", *who])
    row = ws.max_row
    for c in range(1, 8):
        cell = ws.cell(row, c)
        cell.border = box
        cell.alignment = Alignment(vertical="center", horizontal="center" if c > 1 else "left")
        if cell.value in roles:
            cell.fill = PatternFill("solid", fgColor=roles[cell.value])

# Two morning and two afternoon surgery rows read as one session each
ws.merge_cells("A5:A6")
ws.merge_cells("B5:B6")
ws.merge_cells("A10:A11")
ws.merge_cells("B10:B11")

pick = DataValidation(
    type="list", formula1='"' + ",".join(roles) + '"', allow_blank=True
)
ws.add_data_validation(pick)
pick.add("C5:G13")

last = ws.max_row
ws[f"A{last + 2}"] = "Sessions staffed"
ws[f"A{last + 2}"].font = Font(name="Calibri", bold=True)
for c in "CDEFG":
    ws[f"{c}{last + 2}"] = f'=COUNTA({c}5:{c}{last})'
    ws[f"{c}{last + 2}"].alignment = Alignment(horizontal="center")
    ws[f"{c}{last + 2}"].font = Font(name="Calibri", bold=True)

ws.column_dimensions["A"].width = 24
ws.column_dimensions["B"].width = 13
for c in "CDEFG":
    ws.column_dimensions[c].width = 14
ws.freeze_panes = "C5"
ws.page_setup.orientation = "landscape"
ws.print_title_rows = "4:4"
ws.oddFooter.left.text = "Riverside Medical Practice"
ws.oddFooter.right.text = "Printed &D"

# ---- Vaccine fridge log ----
log = wb.create_sheet("Fridge log")
log["A1"] = "Vaccine fridge temperature log"
log["A1"].font = Font(size=14, bold=True, color="1F4E79")
log["A2"] = "Keep between 2 °C and 8 °C. Record twice a day; act on any reading outside the range."
log["A2"].font = Font(italic=True, color="595959")
log.append([])
log.append(["Date", "Time", "Current", "Min", "Max", "Status", "Checked by"])
for cell in log[4]:
    cell.fill = head_fill
    cell.font = head_font
    cell.border = box
    cell.alignment = Alignment(horizontal="center")
readings = [
    (4.6, 3.9, 6.1), (5.0, 4.1, 6.4), (4.2, 3.5, 5.9), (5.4, 4.0, 7.2),
    (4.8, 1.6, 6.0), (5.1, 4.2, 6.3), (4.4, 3.8, 5.8), (6.9, 4.5, 8.9),
    (5.2, 4.3, 6.6), (4.7, 3.9, 6.2),
]
for i, (cur, lo, hi) in enumerate(readings):
    day = date(2026, 3, 2) + timedelta(days=i // 2)
    at = datetime.combine(day, time(8, 15) if i % 2 == 0 else time(17, 45))
    r = log.max_row + 1
    log.append([day, at.time(), cur, lo, hi,
                f'=IF(OR(D{r}<2,E{r}>8),"Out of range","OK")', "Nurse"])
    log[f"A{r}"].number_format = "dd/mm/yyyy"
    log[f"B{r}"].number_format = "hh:mm"
    for c in "CDE":
        log[f"{c}{r}"].number_format = '0.0 "°C"'
    for c in range(1, 8):
        log.cell(r, c).border = box
first, end = 5, log.max_row
red = PatternFill("solid", fgColor="FFC7CE")
log.conditional_formatting.add(
    f"C{first}:E{end}",
    CellIsRule(operator="notBetween", formula=["2", "8"], fill=red,
               font=Font(color="9C0006")),
)
log.conditional_formatting.add(
    f"F{first}:F{end}",
    FormulaRule(formula=[f'$F{first}="Out of range"'], fill=red,
                font=Font(bold=True, color="9C0006")),
)
s = end + 2
for label, fn in (("Lowest", "MIN"), ("Highest", "MAX"), ("Average", "AVERAGE")):
    log[f"B{s}"] = label
    log[f"B{s}"].font = Font(name="Calibri", bold=True)
    log[f"C{s}"] = f"={fn}({'D' if fn == 'MIN' else 'E' if fn == 'MAX' else 'C'}{first}:{'D' if fn == 'MIN' else 'E' if fn == 'MAX' else 'C'}{end})"
    log[f"C{s}"].number_format = '0.0 "°C"'
    s += 1
log[f"B{s}"] = "Readings out of range"
log[f"B{s}"].font = Font(name="Calibri", bold=True)
log[f"C{s}"] = f'=COUNTIF(F{first}:F{end},"Out of range")'
for c, w in zip("ABCDEFG", (12, 22, 11, 9, 9, 15, 13)):
    log.column_dimensions[c].width = w
log.freeze_panes = "A5"
log.sheet_properties.pageSetUpPr.fitToPage = True
log.page_setup.fitToWidth = 1
log.page_setup.fitToHeight = 0

wb.properties.creator = "Desk compatibility tests"
wb.save(sys.argv[1] if len(sys.argv) > 1 else "clinic-rota.xlsx")
