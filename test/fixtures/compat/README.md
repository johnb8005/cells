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
