"""Build referral-letter.docx: a GP's referral to a cardiology clinic.

No real medical .docx was reachable in the public corpora the daily job can
download from, so this builds one the way a practice's letter template
looks: a letterhead table in a first-page-only header, a reference block,
a results table with a shaded header row, a medication list, and a footer
with the page number. The patient and practice are made up.

Run: python3 make_referral_letter.py
"""

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

NAVY = RGBColor(0x1F, 0x3A, 0x5F)


def shade(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def page_field(paragraph):
    run = paragraph.add_run()
    for kind, text in (("begin", None), (None, " PAGE "), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        else:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


doc = Document()
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(11)

section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.left_margin = section.right_margin = Cm(2.2)
section.top_margin = Cm(2)
section.different_first_page_header_footer = True

# Letterhead on page 1 only: practice name left, address right
head = section.first_page_header
table = head.add_table(rows=1, cols=2, width=Cm(16.6))
left, right = table.rows[0].cells
p = left.paragraphs[0]
r = p.add_run("Riverside Family Practice")
r.bold, r.font.size, r.font.color.rgb = True, Pt(16), NAVY
left.add_paragraph("General Practice · Dr A. Mensah · Dr L. Novak")
p = right.paragraphs[0]
p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
p.add_run("12 Mill Lane, Easton EA4 2QT\nTel 01632 960 214\nreception@riverside.example")
head.paragraphs[0].text = ""

# Later pages: a plain running header
section.header.paragraphs[0].text = "Riverside Family Practice — referral (continued)"

for footer in (section.footer, section.first_page_footer):
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run("Page ")
    page_field(p)

doc.add_paragraph("14 March 2026").alignment = WD_ALIGN_PARAGRAPH.RIGHT
doc.add_paragraph(
    "Dr P. Okafor\nConsultant Cardiologist\nEaston General Hospital\nHospital Road, Easton EA1 1AA"
)

ref = doc.add_table(rows=3, cols=2)
ref.style = "Table Grid"
for row, (label, value) in zip(
    ref.rows,
    [
        ("Patient", "Mr Thomas Example (date of birth 02/07/1958)"),
        ("NHS number", "999 000 0000 (test number)"),
        ("Urgency", "Routine, within 6 weeks"),
    ],
):
    row.cells[0].paragraphs[0].add_run(label).bold = True
    row.cells[1].text = value
    shade(row.cells[0], "DCE6F1")

doc.add_paragraph()
doc.add_paragraph("Dear Dr Okafor,")
doc.add_paragraph(
    "Re: exertional chest tightness and an abnormal resting ECG",
).runs[0].bold = True
doc.add_paragraph(
    "Thank you for seeing this 67-year-old retired engineer, who has had "
    "tightness across the chest on walking uphill for about three months. It "
    "settles within five minutes of rest. He has no symptoms at rest, no "
    "palpitations and no syncope. His father had a myocardial infarction at 61."
).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

doc.add_heading("Recent results", level=2)
results = doc.add_table(rows=1, cols=4)
results.style = "Table Grid"
results.alignment = WD_TABLE_ALIGNMENT.CENTER
for cell, text in zip(results.rows[0].cells, ["Test", "Result", "Range", "Date"]):
    cell.paragraphs[0].add_run(text).bold = True
    shade(cell, "1F3A5F")
    cell.paragraphs[0].runs[0].font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
for row in [
    ("Total cholesterol", "6.4 mmol/L", "< 5.0", "02/03/2026"),
    ("LDL cholesterol", "4.1 mmol/L", "< 3.0", "02/03/2026"),
    ("HbA1c", "41 mmol/mol", "20–41", "02/03/2026"),
    ("Blood pressure", "148/92 mmHg", "< 140/90", "10/03/2026"),
]:
    cells = results.add_row().cells
    for cell, text in zip(cells, row):
        cell.text = text
    cells[1].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT

doc.add_paragraph()
doc.add_paragraph(
    "His resting ECG shows T-wave inversion in V4 to V6, which was not present "
    "on a tracing from 2021. I would be grateful for your assessment and for an "
    "exercise test or CT coronary angiography as you think best."
).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

doc.add_heading("Current medication", level=2)
for item in [
    "Amlodipine 5 mg once daily",
    "Atorvastatin 20 mg at night (started 10/03/2026)",
    "Glyceryl trinitrate spray 400 micrograms as needed",
]:
    doc.add_paragraph(item, style="List Bullet")

doc.add_paragraph("Allergies: penicillin (rash).").runs[0].italic = True
doc.add_paragraph("Yours sincerely,")
doc.add_paragraph()
p = doc.add_paragraph()
p.add_run("Dr A. Mensah").bold = True
p.add_run("\nGeneral Practitioner")

doc.save("referral-letter.docx")
