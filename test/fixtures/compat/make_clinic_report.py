"""Build clinic-report.docx: a hospital outpatient clinic's report to a GP.

No real medical .docx was reachable in the public corpora the daily job can
download from (Apache POI, LibreOffice, docx4j and python-docx hold test
files, not clinic letters), so this builds one the way a hospital's report
template looks in Word: a logo and the clinic's address in the header,
"Page X of Y" in the footer, Word's own heading styles (blue, 14pt and 13pt),
patient details on tab stops with dotted leaders, a results table, a
numbered plan and a signature block. The patient and clinic are made up.

Run: python3 make_clinic_report.py (needs python-docx and Pillow)
"""

import io
import os

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image, ImageDraw

TEAL = RGBColor(0x00, 0x6D, 0x77)
HERE = os.path.dirname(os.path.abspath(__file__))


def logo_png():
    """A plain teal cross on a rounded square, as a small clinic logo."""
    img = Image.new("RGBA", (240, 240), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, 239, 239), radius=40, fill=(0, 109, 119, 255))
    d.rectangle((95, 40, 145, 200), fill="white")
    d.rectangle((40, 95, 200, 145), fill="white")
    out = io.BytesIO()
    img.save(out, "PNG")
    out.seek(0)
    return out


def shade(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill)
    tc_pr.append(shd)


def field(paragraph, code):
    run = paragraph.add_run()
    run.font.size = Pt(8.5)
    parts = [("begin", None), (None, f" {code} "), ("separate", None), (None, "1"), ("end", None)]
    for kind, text in parts:
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
        elif text.strip() == code:
            el = OxmlElement("w:instrText")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        else:
            el = OxmlElement("w:t")
            el.text = text
        run._r.append(el)


def bottom_border(paragraph, color="006D77"):
    p_pr = paragraph._p.get_or_add_pPr()
    bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    for k, v in (("val", "single"), ("sz", "8"), ("space", "4"), ("color", color)):
        bottom.set(qn(f"w:{k}"), v)
    bdr.append(bottom)
    p_pr.append(bdr)


doc = Document()
normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(11)
normal.paragraph_format.space_after = Pt(6)

section = doc.sections[0]
section.page_width, section.page_height = Cm(21), Cm(29.7)
section.left_margin = section.right_margin = Cm(2.2)
section.top_margin = Cm(3)
section.header_distance = Cm(1)

# Header: logo, clinic name and address
head = section.header.paragraphs[0]
head.add_run().add_picture(logo_png(), width=Cm(1.4))
r = head.add_run("  Northgate Hospital · Diabetes and Endocrinology Clinic")
r.bold, r.font.size, r.font.color.rgb = True, Pt(13), TEAL
sub = section.header.add_paragraph("Northgate Road, Easton EA2 9NH · Clinic 01632 960 455 · endo.clinic@northgate.example")
sub.runs[0].font.size = Pt(8.5)
bottom_border(sub)

# Footer: confidentiality line and "Page X of Y"
foot = section.footer.paragraphs[0]
foot.add_run("Confidential: patient information").font.size = Pt(8.5)
pages = section.footer.add_paragraph()
pages.alignment = WD_ALIGN_PARAGRAPH.RIGHT
pages.add_run("Page ").font.size = Pt(8.5)
field(pages, "PAGE")
pages.add_run(" of ").font.size = Pt(8.5)
field(pages, "NUMPAGES")

doc.add_heading("Outpatient Clinic Report", level=1)

details = [
    ("Patient", "Ms Jane Sample"),
    ("Date of birth", "14/05/1971"),
    ("Hospital number", "NGH 000 1234 (test number)"),
    ("Clinic date", "9 December 2026"),
    ("Seen by", "Dr R. Haddad, Consultant Endocrinologist"),
]
for label, value in details:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.tab_stops.add_tab_stop(Cm(4.5), WD_TAB_ALIGNMENT.LEFT, WD_TAB_LEADER.DOTS)
    p.add_run(label).bold = True
    p.add_run("\t" + value)

doc.add_paragraph(
    "To: Dr A. Mensah, Riverside Family Practice, 12 Mill Lane, Easton EA4 2QT"
).paragraph_format.space_before = Pt(10)

doc.add_heading("Diagnosis", level=2)
doc.add_paragraph("Type 2 diabetes mellitus, suboptimal control", style="List Bullet")
doc.add_paragraph("Primary hypothyroidism, stable on replacement", style="List Bullet")

doc.add_heading("History", level=2)
doc.add_paragraph(
    "Ms Sample was reviewed in clinic today. She reports more thirst over the "
    "last two months and has gained 3 kg since her last visit. She takes her "
    "metformin regularly and has had no hypoglycaemic episodes. Her thyroid "
    "symptoms are well controlled."
).alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

doc.add_heading("Results", level=2)
results = doc.add_table(rows=1, cols=4)
results.style = "Light Grid Accent 1"
results.alignment = WD_TABLE_ALIGNMENT.CENTER
for cell, text in zip(results.rows[0].cells, ["Test", "Result", "Reference range", "Previous"]):
    cell.text = text
for row in [
    ("HbA1c", "64 mmol/mol", "20–41", "58 (June)"),
    ("Fasting glucose", "9.2 mmol/L", "3.9–5.5", "8.1"),
    ("TSH", "2.1 mU/L", "0.3–4.2", "2.4"),
    ("eGFR", "78 mL/min", "> 60", "81"),
]:
    cells = results.add_row().cells
    for cell, text in zip(cells, row):
        cell.text = text

doc.add_heading("Plan", level=2)
for step in [
    "Add sitagliptin 100 mg once daily to metformin.",
    "Continue levothyroxine 75 micrograms once daily.",
    "Repeat HbA1c and renal function in three months.",
    "Refer to the dietitian for a weight management review.",
]:
    doc.add_paragraph(step, style="List Number")

doc.add_paragraph(
    "I will see her again in clinic in four months. Please do not hesitate to "
    "contact me if you have any concerns in the meantime."
)
doc.add_paragraph("Yours sincerely,").paragraph_format.space_before = Pt(12)
sig = doc.add_paragraph()
sig.paragraph_format.space_before = Pt(24)
sig.add_run("Dr R. Haddad").bold = True
sig.add_run("\nConsultant Endocrinologist\nGMC 0000000 (test number)")

doc.add_paragraph("cc: Ms Jane Sample (patient)").runs[0].italic = True

doc.core_properties.author = "Northgate Hospital"
doc.core_properties.title = "Outpatient Clinic Report"
doc.save(os.path.join(HERE, "clinic-report.docx"))
