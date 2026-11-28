# Real-world file compatibility fixtures

Files that Cells and Letter must open like Excel and Word do. Each one
reproduces what a real file we tested does, and comes with the tests that
load it (`apps/cells/__tests__/xlsxCompat.test.ts` and similar).

## loan-schedule.xlsx

Shaped like Excel's own **Loan Amortization Schedule** template, which an
accountant or anyone with a loan is likely to have. The real file we tested
was downloaded on 2026-11-26 from a public GitHub repository:

https://media.githubusercontent.com/media/Cqkkkkkk/TableCrawler/HEAD/storage/invoce/loan_amortization_schedule.xlsx

That file is Microsoft's template, and that repository has no licence, so it
isn't copied here. `make_loan_schedule.py` builds a file with the same
sheet, table, names, formulas and formats, and writes the package the way
Excel's templates do. Run it with `python3 test/fixtures/compat/make_loan_schedule.py`
(it needs openpyxl).

What it covers:

- `docProps/app.xml` written with an `ap:` namespace prefix, and
  relationships with absolute targets (`/xl/tables/table1.xml`). Before the
  fix, the file wouldn't open in Cells at all.
- A table (`PaymentSchedule3`) whose formulas use structured references:
  `PaymentSchedule3[[#This Row],[Interest]]`, `[[#Headers],[…]]`,
  `PaymentSchedule3[Ending↵Balance]`.
- Defined names that are formulas, not ranges (`LoanIsGood`,
  `TotalInterest`, `ActualNumberOfPayments`), some used with the sheet name
  (`'Loan Schedule'!LoanIsGood`).
- A running total `SUM(INDEX(Table[Interest],1,1):[@Interest])`.
- Number formats `"$"#,##0.00` and `0.00%`.

## bank-rate-sheet.xlsx

A bank's daily rate sheet: market rates and advance rates on ten sheets,
"Indications as of 01/31/2014 at 08:38 AM". An accountant or treasurer
downloads one like it from their bank. It's Apache POI's test file
`56278.xlsx`, attached to POI bug 56278 by the person who had the file, and
copied unchanged from:

https://raw.githubusercontent.com/apache/poi/trunk/test-data/spreadsheet/56278.xlsx

Licence: Apache License 2.0, as for the rest of Apache POI
(https://www.apache.org/licenses/LICENSE-2.0). It holds published market
rates, no one's personal details. Cells tests it with
`apps/cells/__tests__/xlsxCompat.test.ts`. What it covers:

- Rows and cells written without their `r="…"` address, and no
  `styles.xml`, the way exports from business systems write them. Excel
  opens the file; before the fix Cells refused it ("Invalid row number in
  model").
- Long text in A2 that Excel lets run on over the empty cells to its right.
  Before the fix Cells cut it off at the column edge.
