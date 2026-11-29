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

## independent-contractor-agreement.docx

Common Paper's **Independent Contractor Agreement** (version 1.0), a
standard contract a lawyer or a small company's admin is likely to have
open. Copied unchanged from the `open-agreements` npm package (0.10.2,
`templates/common-paper-cc-by-4.0/common-paper-independent-contractor-agreement/template.docx`),
downloaded on 2026-11-27. The fields are still `{placeholders}`, so it holds
no one's details.

Source: https://commonpaper.com/standards/independent-contractor-agreement.
Licence: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Based on
the Common Paper Independent Contractor Agreement, available at
https://commonpaper.com. Copyright Common Paper, Inc.

The file is a Google Docs export, and Letter tests it with
`apps/letter/__tests__/docxCompat.test.ts`. What it covers:

- Clauses numbered 1. / 1.1 / a. by a multilevel list on the Heading 1
  style. Before the fix every number was lost.
- Clauses written in Heading 1 but formatted as body text (8 pt, not bold).
  Before the fix each one showed as a large bold heading.
- Every table row marked `<w:tblHeader w:val="0"/>`. Before the fix every
  cell of every table was bold, as a header.
- Yellow highlighted fields to fill in, which came in unhighlighted.

## employment-offer-letter.docx

OpenAgreements' **Employment Offer Letter (California)** (version 0.1.0),
the letter an office manager or HR admin sends a new hire. Copied unchanged
from the `open-agreements` npm package (0.10.2,
`templates/openagreements-cc-by-4.0/openagreements-employment-offer-letter-california/template.docx`),
downloaded on 2026-11-29. Its fields are still `[placeholders]`, so it holds
no one's details.

Source: https://github.com/open-agreements/open-agreements/tree/main/templates/openagreements-employment-offer-letter-california.
Licence: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Authored
by OpenAgreements contributors.

Letter tests it with `apps/letter/__tests__/docxCompat.test.ts`. What it
covers:

- House paragraph styles (`OA Title`, `OA Section Heading`) instead of
  Word's Title and Heading styles. Before the fix the title and headings
  came in as plain text.
- Numbered clause headings with a paragraph of body text after each.
  Before the fix every clause was numbered "1.".
