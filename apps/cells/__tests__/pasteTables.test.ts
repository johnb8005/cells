import { beforeEach, describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { clipboard } from "../engine/clipboard";
import { parseTSV, toTSV } from "../engine/formulaUtils";
import { clipboardGrid, htmlTableGrid } from "../engine/pasteParse";

useDom();

// What Chrome puts on the clipboard for a table selected on a web page:
// inline styles, links, <br> and paragraphs inside cells, spans
const WEB_PAGE = `<meta charset='utf-8'><table id="t" style="border-collapse: collapse;"><thead><tr><th style="border: 1px solid;">City</th><th>Country</th><th>Population</th><th>Notes</th></tr></thead><tbody>
<tr><td><a href="https://example.com/istanbul">Istanbul</a></td><td>T&uuml;rkiye</td><td>15,655,924</td><td>Spans two<br>continents</td></tr>
<tr><td>Moscow</td><td>Russia</td><td>13010112</td><td><p>Capital</p><p>Largest   metro</p></td></tr>
<tr><td rowspan="2">Saint Petersburg &amp; area</td><td>Russia</td><td>5601911</td><td>&nbsp;</td></tr>
<tr><td>Russia</td><td>5000000</td><td>Estimate</td></tr>
<tr><td colspan="2">Berlin, Germany</td><td>3850809</td><td>Capital</td></tr>
</tbody></table>`;

// Google Sheets wraps its table in a custom element with a <style> first
const GOOGLE_SHEETS = `<meta charset="utf-8"><google-sheets-html-origin><style type="text/css"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1" style="table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none" data-sheets-root="1"><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">Item</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">Qty</td></tr><tr style="height:21px;"><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;">Line one<br/>line two</td><td style="overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;text-align:right;" data-sheets-value="{&quot;1&quot;:3,&quot;3&quot;:42}">42</td></tr></tbody></table></google-sheets-html-origin>`;

// Excel for Windows: a whole HTML document with Office namespaces
const EXCEL = `<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta http-equiv=Content-Type content="text/html; charset=utf-8"><meta name=ProgId content=Excel.Sheet><style><!--table {mso-displayed-decimal-separator:"\\.";} .xl65 {mso-number-format:"\\#\\,\\#\\#0";}--></style></head>
<body link="#0563C1" vlink="#954F72">
<table border=0 cellpadding=0 cellspacing=0 width=128 style='border-collapse:collapse;width:96pt'>
<!--StartFragment-->
 <col width=64 span=2 style='width:48pt'>
 <tr height=20 style='height:15.0pt'>
  <td height=20 width=64 style='height:15.0pt;width:48pt'>Name</td>
  <td width=64 style='width:48pt'>Amount</td>
 </tr>
 <tr height=40 style='height:30.0pt'>
  <td height=40 class=xl66 width=64 style='height:30.0pt;width:48pt'>Ada<br style='mso-data-placement:same-cell;' />Lovelace</td>
  <td align=right x:num>1234</td>
 </tr>
<!--EndFragment-->
</table>
</body>
</html>`;

describe("htmlTableGrid", () => {
  test("a table copied from a web page keeps its cells", () => {
    expect(htmlTableGrid(WEB_PAGE)).toEqual([
      ["City", "Country", "Population", "Notes"],
      ["Istanbul", "Türkiye", "15,655,924", "Spans two\ncontinents"],
      ["Moscow", "Russia", "13010112", "Capital\nLargest metro"],
      ["Saint Petersburg & area", "Russia", "5601911", ""],
      ["", "Russia", "5000000", "Estimate"],
      ["Berlin, Germany", "", "3850809", "Capital"],
    ]);
  });

  test("Google Sheets", () => {
    expect(htmlTableGrid(GOOGLE_SHEETS)).toEqual([
      ["Item", "Qty"],
      ["Line one\nline two", "42"],
    ]);
  });

  test("Excel", () => {
    expect(htmlTableGrid(EXCEL)).toEqual([
      ["Name", "Amount"],
      ["Ada\nLovelace", "1234"],
    ]);
  });

  test("nested tables stay inside their cell", () => {
    const html =
      "<table><tr><td>a</td><td><table><tr><td>x</td><td>y</td></tr></table></td></tr><tr><td>b</td><td>c</td></tr></table>";
    expect(htmlTableGrid(html)).toEqual([
      ["a", "xy"],
      ["b", "c"],
    ]);
  });

  test("no table, or a table inside other text, is not a grid", () => {
    expect(htmlTableGrid("<p>Just <b>words</b></p>")).toBeNull();
    expect(
      htmlTableGrid("<p>Intro</p><table><tr><td>1</td></tr></table>"),
    ).toBeNull();
  });
});

describe("clipboardGrid", () => {
  test("prefers the HTML table over the browser's plain text", () => {
    const text = "\nCity\tCountry\nIstanbul\tTürkiye\tSpans two\ncontinents\n";
    expect(clipboardGrid(text, WEB_PAGE)[1][3]).toBe("Spans two\ncontinents");
  });

  test("falls back to TSV without HTML", () => {
    expect(clipboardGrid("a\tb\nc\td\n", "")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  test("falls back to TSV when the HTML has no table", () => {
    expect(clipboardGrid("a\tb", "<span>a\tb</span>")).toEqual([["a", "b"]]);
  });
});

describe("TSV with quoted cells (Excel, Google Sheets, Numbers)", () => {
  test("a quoted cell holds line breaks, tabs and quotes", () => {
    expect(
      parseTSV('Name\tNote\nAda\t"line 1\nline 2"\nBob\t"say ""hi""\tok"\n'),
    ).toEqual([
      ["Name", "Note"],
      ["Ada", "line 1\nline 2"],
      ["Bob", 'say "hi"\tok'],
    ]);
  });

  test("a quote that does not wrap the whole cell is literal", () => {
    expect(parseTSV('"quoted" word\tb\n"open\tc')).toEqual([
      ['"quoted" word', "b"],
      ['"open', "c"],
    ]);
  });

  test("empty cells and rows are kept", () => {
    expect(parseTSV("a\t\tc\n\nd")).toEqual([["a", "", "c"], [""], ["d"]]);
  });

  test("copying multi-line cells round-trips", () => {
    const rows = [
      ["a", "two\nlines"],
      ['"q"', "tab\there"],
    ];
    expect(toTSV(rows)).toBe('a\t"two\nlines"\n"""q"""\t"tab\there"');
    expect(parseTSV(toTSV(rows))).toEqual(rows);
  });
});

describe("pasting into the grid", () => {
  beforeEach(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    clipboard.clearMarker();
    formulaEngine.loadWorkbook();
    selection.setSelection({
      start: { row: 0, col: 0 },
      end: { row: 0, col: 0 },
    });
  });

  test("a web page table fills the cells, numbers as numbers", () => {
    clipboard.paste("City\tCountry\n…", undefined, WEB_PAGE);
    expect(store.getCell(0, 0)?.value).toBe("City");
    expect(store.getCell(1, 3)?.value).toBe("Spans two\ncontinents");
    expect(store.getCell(2, 2)?.value).toBe(13010112);
    expect(store.getCell(4, 1)?.value).toBe("Russia");
    expect(store.getCell(5, 0)?.value).toBe("Berlin, Germany");
    expect(selection.getEffectiveRange()).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 5, col: 3 },
    });
  });

  test("HTML alone (no plain text) still pastes", () => {
    clipboard.paste("", undefined, GOOGLE_SHEETS);
    expect(store.getCell(1, 1)?.value).toBe(42);
  });

  test("one undo removes the pasted table", () => {
    clipboard.paste("", undefined, EXCEL);
    expect(store.getCell(1, 1)?.value).toBe(1234);
    history.undo();
    expect(store.getCell(1, 1)).toBeUndefined();
  });

  test("paste transposed works on an HTML table", () => {
    clipboard.paste("", "transpose", EXCEL);
    expect(store.getCell(0, 1)?.value).toBe("Ada\nLovelace");
    expect(store.getCell(1, 0)?.value).toBe("Amount");
  });

  test("our own copy still pastes the rich internal version", () => {
    store.setCell(0, 0, 1);
    store.setCell(1, 0, null, "=A1*10");
    formulaEngine.loadWorkbook();
    selection.setSelection({
      start: { row: 0, col: 0 },
      end: { row: 1, col: 0 },
    });
    const tsv = clipboard.copy("copy");
    selection.setSelection({
      start: { row: 0, col: 2 },
      end: { row: 0, col: 2 },
    });
    clipboard.paste(tsv, undefined, null);
    expect(store.getCell(1, 2)?.formula).toBe("=C1*10");
  });
});
