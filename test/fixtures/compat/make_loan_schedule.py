"""Build loan-schedule.xlsx, a test file shaped like Excel's own loan
amortization template (see README.md for why the template itself isn't
here). Run: python3 test/fixtures/compat/make_loan_schedule.py
"""

import io
import os
import re
import zipfile

from openpyxl import Workbook
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.table import Table, TableStyleInfo

HERE = os.path.dirname(os.path.abspath(__file__))
SHEET = "Loan Schedule"
T = "PaymentSchedule3"
COLS = [
    "Payment Number", "Payment Date", "Beginning\nBalance",
    "Scheduled Payment", "Extra\nPayment", "Total\nPayment", "Principal",
    "Interest", "Ending\nBalance", "Cumulative\nInterest",
]
MONEY = '"$"#,##0.00'

wb = Workbook()
ws = wb.active
ws.title = SHEET
ws["B2"] = "Loan Amortization Schedule"
inputs = [
    ("Loan amount", 5000, MONEY),
    ("Annual interest rate", 0.04, "0.00%"),
    ("Loan period in years", 1, "0"),
    ("Number of payments per year", 12, "0"),
    ("Start date of loan", 46352, "m/d/yyyy"),  # 2026-11-26
]
for i, (label, value, fmt) in enumerate(inputs):
    ws.cell(5 + i, 2, label)
    ws.cell(5 + i, 5, value).number_format = fmt
ws["B11"] = "Optional extra payments"
ws["E11"] = 100
ws["E11"].number_format = MONEY

summary = [
    ("Scheduled payment",
     'IF(LoanIsGood,-PMT(InterestRate/PaymentsPerYear,ScheduledNumberOfPayments,LoanAmount),"")', MONEY),
    ("Scheduled number of payments", 'IF(LoanIsGood,LoanPeriod*PaymentsPerYear,"")', "0"),
    ("Actual number of payments", "ActualNumberOfPayments", "0"),
    ("Total early payments", "TotalEarlyPayments", MONEY),
    ("Total interest", "TotalInterest", MONEY),
]
for i, (label, formula, fmt) in enumerate(summary):
    ws.cell(5 + i, 7, label)
    ws.cell(5 + i, 9, "=" + formula).number_format = fmt

for j, name in enumerate(COLS):
    ws.cell(13, 2 + j, name)

this = lambda col: f"{T}[[#This Row],[{col}]]"
head = f"ROW({T}[[#Headers],[Payment Number]])"
row = [
    f'IF(LoanIsGood,IF(ROW()-{head}>ScheduledNumberOfPayments,"",ROW()-{head}),"")',
    f'IF({this("Payment Number")}<>"",EOMONTH(LoanStartDate,ROW({this("Payment Number")})-{head}-2)+DAY(LoanStartDate),"")',
    f'IF({this("Payment Number")}<>"",IF(ROW()-ROW({T}[[#Headers],[Beginning\nBalance]])=1,LoanAmount,INDEX({T}[Ending\nBalance],ROW()-ROW({T}[[#Headers],[Beginning\nBalance]])-1)),"")',
    f'IF({this("Payment Number")}<>"",ScheduledPayment,"")',
    f'IF({this("Payment Number")}<>"",IF({this("Scheduled Payment")}+ExtraPayments<{this("Beginning\nBalance")},ExtraPayments,IF({this("Beginning\nBalance")}-{this("Scheduled Payment")}>0,{this("Beginning\nBalance")}-{this("Scheduled Payment")},0)),"")',
    f'IF({this("Payment Number")}<>"",IF({this("Scheduled Payment")}+{this("Extra\nPayment")}<={this("Beginning\nBalance")},{this("Scheduled Payment")}+{this("Extra\nPayment")},{this("Beginning\nBalance")}),"")',
    f'IF({this("Payment Number")}<>"",{this("Total\nPayment")}-{this("Interest")},"")',
    f'IF({this("Payment Number")}<>"",{this("Beginning\nBalance")}*(InterestRate/PaymentsPerYear),"")',
    f'IF({this("Payment Number")}<>"",IF({this("Scheduled Payment")}+{this("Extra\nPayment")}<={this("Beginning\nBalance")},{this("Beginning\nBalance")}-{this("Principal")},0),"")',
    f'IF({this("Payment Number")}<>"",SUM(INDEX({T}[Interest],1,1):{this("Interest")}),"")',
]
for r in range(14, 24):
    for j, formula in enumerate(row):
        c = ws.cell(r, 2 + j, "=" + formula)
        c.number_format = "0" if j == 0 else ("m/d/yyyy" if j == 1 else MONEY)

table = Table(displayName=T, ref="B13:K23")
table.tableStyleInfo = TableStyleInfo(name="TableStyleLight1", showRowStripes=True)
ws.add_table(table)

names = {
    "LoanAmount": f"'{SHEET}'!$E$5",
    "InterestRate": f"'{SHEET}'!$E$6",
    "LoanPeriod": f"'{SHEET}'!$E$7",
    "PaymentsPerYear": f"'{SHEET}'!$E$8",
    "LoanStartDate": f"'{SHEET}'!$E$9",
    "ExtraPayments": f"'{SHEET}'!$E$11",
    "ScheduledPayment": f"'{SHEET}'!$I$5",
    "ScheduledNumberOfPayments": f"'{SHEET}'!$I$6",
    "LoanIsGood": f"('{SHEET}'!$E$5*'{SHEET}'!$E$6*'{SHEET}'!$E$7*'{SHEET}'!$E$9)>0",
    "End_Bal": f"{T}[Ending\nBalance]",
    "ActualNumberOfPayments": f"IFERROR(IF('{SHEET}'!LoanIsGood,IF('{SHEET}'!PaymentsPerYear=1,1,MATCH(0.01,'{SHEET}'!End_Bal,-1)+1)),\"\")",
    "TotalEarlyPayments": f"SUM({T}[Extra\nPayment])",
    "TotalInterest": f"SUM({T}[Interest])",
}
for name, formula in names.items():
    ws.defined_names[name] = DefinedName(name, attr_text=formula, localSheetId=0)

buf = io.BytesIO()
wb.save(buf)

# Write the package the way Excel's templates are: extended properties with
# an "ap:" prefix, and relationships with absolute targets
src = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
out_path = os.path.join(HERE, "loan-schedule.xlsx")
with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as out:
    for item in src.infolist():
        data = src.read(item.filename)
        if item.filename == "docProps/app.xml":
            text = data.decode()
            text = re.sub(r"<(/?)(?!\?)", r"<\1ap:", text)
            text = text.replace("<ap:?", "<?").replace(
                'xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"',
                'xmlns:ap="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"',
            )
            text = text.replace("<ap:vt:", "<vt:").replace("</ap:vt:", "</vt:")
            data = text.encode()
        elif item.filename == "xl/worksheets/_rels/sheet1.xml.rels":
            data = data.replace(b'Target="/xl/', b'Target="/xl/').replace(
                b'Target="../tables/', b'Target="/xl/tables/'
            )
        out.writestr(item, data)
print("wrote", out_path)
