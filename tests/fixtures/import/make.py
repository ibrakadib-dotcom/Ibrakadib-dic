"""Regenerates the import fixtures with independent tools (openpyxl, python-docx).
   python3 tests/fixtures/import/make.py"""
import datetime, os
from openpyxl import Workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from docx import Document

here = os.path.dirname(os.path.abspath(__file__))
HEAD = ['الكلمة', 'الجذر', 'نوع الكلمة', 'الترجمة الفرنسية', 'English', 'مثال', 'ترجمة المثال', 'حاشية']
ROWS = [
    ['كِتَاب', 'ك ت ب', 'اسم', 'livre ; ouvrage', 'book', 'قرأتُ الكتاب', "J'ai lu le livre", 'جمعه كُتُب'],
    ['', '', '', 'écrit', 'writing', '', '', ''],
    ['مَكْتَبَة', 'ك ت ب', 'اسم', 'bibliothèque', 'library', '', '', ''],
    ['دَرَسَ', 'د ر س', 'فعل', 'étudier', 'to study', '', '', ''],
    ['كتاب', 'ك ت ب', 'اسم', 'livre', 'book', '', '', ''],
    ['عَشَرَة', '', 'عدد', 10, 'ten', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    ['', '', '', 'sans entrée', 'orphan', '', '', ''],
]

wb = Workbook()
ws = wb.active
ws.title = 'معجم'
ws.append(HEAD)
for r in ROWS:
    ws.append(r)
ws['A10'] = CellRichText([TextBlock(InlineFont(b=True), 'قَلَم'), ''])
ws['D10'] = CellRichText(['sty', TextBlock(InlineFont(i=True), 'lo')])
ws['E10'] = 'pen'
ws2 = wb.create_sheet('ملاحظات')
ws2['A1'] = 'تاريخ'
ws2['B1'] = datetime.date(2026, 3, 15)
ws2['A3'] = 0.1 + 0.2
ws2['B3'] = True
wb.save(os.path.join(here, 'dictionary.xlsx'))

doc = Document()
doc.add_heading('أ', level=1)
def entry(head, rest, italic=None):
    p = doc.add_paragraph()
    p.add_run(head).bold = True
    p.add_run(rest)
    if italic:
        p.add_run(italic).italic = True
entry('أَب', ' : père, papa ', '(n.)')
entry('أُمّ', ' : mère')
doc.add_heading('ب', level=1)
entry('بَاب', ' : porte')
entry('بَيْت', ' : maison, foyer')
doc.add_paragraph('')
doc.save(os.path.join(here, 'dictionary-bold.docx'))

doc = Document()
doc.add_paragraph('قائمة الكلمات')
t = doc.add_table(rows=1, cols=3)
for c, h in zip(t.rows[0].cells, ['الكلمة', 'français', 'english']):
    c.text = h
for row in [['شَمْس', 'soleil', 'sun'], ['قَمَر', 'lune', 'moon'], ['نَجْم', 'étoile', 'star']]:
    cells = t.add_row().cells
    for c, v in zip(cells, row):
        c.text = v
doc.save(os.path.join(here, 'dictionary-table.docx'))

# CSV: UTF-8 with BOM, semicolons; and Windows-1256 with tabs (what Excel on Windows writes)
with open(os.path.join(here, 'utf8-semicolon.csv'), 'w', encoding='utf-8-sig', newline='') as f:
    f.write('الكلمة;الترجمة;ملاحظة\r\n')
    f.write('كِتَاب;livre;"نص فيه ; فاصلة\nوسطر ثانٍ"\r\n')
    f.write('قَلَم;"crayon ""à papier""";\r\n')
with open(os.path.join(here, 'cp1256-tab.txt'), 'w', encoding='cp1256', newline='') as f:
    f.write('كلمة\tترجمة\r\nباب\tporte\r\nبيت\tmaison, élève\r\n')
