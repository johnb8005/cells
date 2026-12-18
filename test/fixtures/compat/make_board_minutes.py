"""Build board-minutes.docx: a charity's board meeting minutes.

No minutes .docx with a licence that allows keeping a copy was reachable in
the public corpora the daily job can download from (Apache POI, LibreOffice,
docx4j and python-docx hold test files, not minutes), so this builds one the
way minutes look when written on Word's own template: Title and Subtitle
(italic), Heading 1 to 3 (bold, blue), Heading 4 (bold italic), Heading 5
and 6 (not bold), Quote and Intense Quote for the resolutions, and two house
styles: "Motion" in bold small capitals and "Attendees" in capitals. All the
look comes from the styles, not from the runs, which is what Word's users
get when they pick a style from the gallery. The charity and the people are
made up.

Run: python3 make_board_minutes.py (needs python-docx)
"""

import os

from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.shared import Pt, RGBColor

HERE = os.path.dirname(os.path.abspath(__file__))


def build():
    doc = Document()

    motion = doc.styles.add_style("Motion", WD_STYLE_TYPE.PARAGRAPH)
    motion.base_style = doc.styles["Normal"]
    motion.font.bold = True
    motion.font.small_caps = True
    motion.font.color.rgb = RGBColor(0x1F, 0x3A, 0x5F)

    attendees = doc.styles.add_style("Attendees", WD_STYLE_TYPE.PARAGRAPH)
    attendees.base_style = doc.styles["Normal"]
    attendees.font.all_caps = True
    attendees.font.size = Pt(9)

    doc.add_paragraph("Riverside Food Bank", style="Title")
    doc.add_paragraph(
        "Minutes of the board meeting, Thursday 12 March 2026", style="Subtitle"
    )

    doc.add_paragraph("Present", style="Heading 5")
    doc.add_paragraph(
        "A. Lindqvist (chair), M. Okoro (treasurer), J. Patel (secretary), "
        "R. Haddad, S. Moreau",
        style="Attendees",
    )
    doc.add_paragraph("Apologies", style="Heading 5")
    doc.add_paragraph("T. Novak", style="Attendees")

    doc.add_paragraph("1. Minutes of the last meeting", style="Heading 1")
    doc.add_paragraph(
        "The minutes of the meeting on 12 February 2026 were agreed as a "
        "true record and signed by the chair."
    )

    doc.add_paragraph("2. Treasurer's report", style="Heading 1")
    doc.add_paragraph("Income and spending", style="Heading 2")
    doc.add_paragraph(
        "Donations for the quarter came to £18,420, up from £15,900 last "
        "year. Spending on food was £11,230 and on the van £2,140."
    )
    doc.add_paragraph("Reserves", style="Heading 3")
    doc.add_paragraph(
        "Reserves stand at four months of running costs, inside the "
        "policy's range of three to six months."
    )
    doc.add_paragraph("Questions from the board", style="Heading 4")
    doc.add_paragraph(
        "R. Haddad asked whether the van's insurance renewal was included. "
        "The treasurer confirmed it was, at £640."
    )
    doc.add_paragraph("Motion 2026/04", style="Motion")
    doc.add_paragraph(
        "That the accounts for the quarter to 28 February 2026 be approved.",
        style="Quote",
    )
    doc.add_paragraph(
        "Carried: five in favour, none against.", style="Intense Quote"
    )

    doc.add_paragraph("3. Volunteers", style="Heading 1")
    doc.add_paragraph(
        "The secretary reported 46 active volunteers and a waiting list for "
        "Saturday shifts. Training for new drivers is booked for April."
    )
    doc.add_paragraph("Safeguarding", style="Heading 6")
    doc.add_paragraph(
        "All drivers' checks are up to date. The policy is due for review in "
        "June."
    )

    doc.add_paragraph("4. Date of the next meeting", style="Heading 1")
    doc.add_paragraph("Thursday 9 April 2026, 6.30pm, at the church hall.")

    doc.core_properties.author = "Riverside Food Bank"
    doc.core_properties.title = "Board minutes, March 2026"
    doc.save(os.path.join(HERE, "board-minutes.docx"))


if __name__ == "__main__":
    build()
