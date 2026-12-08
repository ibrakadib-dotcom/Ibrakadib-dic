/**
 * Export the dictionary as a table (Excel .xlsx or CSV) that the importer
 * reads back unchanged: one row per sense, the headword only on an entry's
 * first row (later rows continue it), one extra row per additional example.
 * Column titles are in the dictionary's metalanguage and are recognised by
 * the import mapping in any of the three UI languages.
 */
import { zipSync, strToU8 } from 'fflate';
import { CONTENT_STRINGS, metaLangFor, type MetaLang } from '../i18n/content';
import { isRtlLanguage } from '../lang/sortKey';
import { colIndex } from '../import/readers';
import { columnName } from '../import/mapping';
import { RELATION_TYPES, sourceLanguage, targetLanguages, type EntryDoc, type FieldDef, type ProjectSettings } from '../types';

const HEAD: Record<MetaLang, Record<string, string>> = {
  ar: { headword: 'الكلمة', homonym: 'رقم المشترك', root: 'الجذر', sortAs: 'الترتيب', status: 'الحالة', definition: 'التعريف',
    translation: 'الترجمة', example: 'مثال', footnote: 'حاشية', synonym: 'مرادفات', antonym: 'أضداد', see: 'انظر', compare: 'قارن' },
  fr: { headword: 'Entrée', homonym: 'Homonyme', root: 'Racine', sortAs: 'Tri', status: 'Statut', definition: 'Définition',
    translation: 'Traduction', example: 'Exemple', footnote: 'Note', synonym: 'Synonymes', antonym: 'Antonymes', see: 'Voir', compare: 'Comparer' },
  en: { headword: 'Headword', homonym: 'Homonym', root: 'Root', sortAs: 'Sort as', status: 'Status', definition: 'Definition',
    translation: 'Translation', example: 'Example', footnote: 'Footnote', synonym: 'Synonyms', antonym: 'Antonyms', see: 'See', compare: 'Compare' },
};

export interface Table { header: string[]; rows: string[][]; rtl: boolean }

/** Build the table. Columns that would be empty in every row are left out. */
export function entriesToTable(entries: EntryDoc[], settings: ProjectSettings, fields: FieldDef[]): Table {
  const src = sourceLanguage(settings);
  const targets = targetLanguages(settings);
  const meta = metaLangFor(src);
  const H = HEAD[meta];
  const C = CONTENT_STRINGS[meta];
  const lname = (l: string) => C.languages[l] ?? l;
  const label = (f: FieldDef) => f.labels[meta] || f.labels.en || f.key;
  const optLabel = (f: FieldDef, code: string) => C.options[f.key]?.[code] ?? code;
  const value = (f: FieldDef, raw: string | undefined) => {
    if (!raw) return '';
    if (f.type === 'multiselect') { try { return (JSON.parse(raw) as string[]).map((c) => optLabel(f, c)).join('، '); } catch { return raw; } }
    if (f.type === 'select') return optLabel(f, raw);
    return raw;
  };
  const entryFields = fields.filter((f) => f.level === 'entry');
  const senseFields = fields.filter((f) => f.level === 'sense');
  const exLangs = [src, ...targets];
  const maxFn = Math.max(0, ...entries.map((e) => e.footnotes.length));

  type Col = { title: string; get: (e: EntryDoc, si: number, xi: number, first: boolean) => string };
  const cols: Col[] = [
    { title: H.headword, get: (e, _s, _x, first) => (first ? e.headword : '') },
    { title: H.homonym, get: (e, _s, _x, first) => (first && e.homonymNo ? String(e.homonymNo) : '') },
    { title: H.root, get: (e, _s, _x, first) => (first ? e.root : '') },
    ...entryFields.map((f): Col => ({ title: label(f), get: (e, _s, _x, first) => (first ? value(f, e.fields[f.key]) : '') })),
    ...targets.map((l): Col => ({ title: `${H.translation} ${lname(l)}`, get: (e, si, xi) => (xi ? '' : e.senses[si]?.translations.find((t) => t.lang === l)?.text ?? '') })),
    { title: H.definition, get: (e, si, xi) => (xi ? '' : e.senses[si]?.definition ?? '') },
    ...senseFields.map((f): Col => ({ title: label(f), get: (e, si, xi) => (xi ? '' : value(f, e.senses[si]?.fields[f.key])) })),
    ...exLangs.map((l): Col => ({ title: `${H.example} ${lname(l)}`, get: (e, si, xi) => e.senses[si]?.examples[xi]?.texts[l] ?? '' })),
    ...RELATION_TYPES.map((r): Col => ({ title: H[r], get: (e, _s, _x, first) => (first ? e.relations.filter((x) => x.type === r).map((x) => x.toText).join('، ') : '') })),
    ...Array.from({ length: maxFn }, (_, i): Col => ({ title: H.footnote, get: (e, _s, _x, first) => (first ? e.footnotes[i]?.text ?? '' : '') })),
    { title: H.sortAs, get: (e, _s, _x, first) => (first ? e.sortAs : '') },
    { title: H.status, get: (e, _s, _x, first) => (first ? e.status : '') },
  ];

  const rows: string[][] = [];
  for (const e of entries) {
    let first = true;
    e.senses.forEach((s, si) => {
      const nx = Math.max(1, s.examples.length);
      for (let xi = 0; xi < nx; xi++) {
        rows.push(cols.map((c) => c.get(e, si, xi, first)));
        first = false;
      }
    });
    if (!e.senses.length) rows.push(cols.map((c) => c.get(e, 0, 0, true)));
  }
  // Keep the headword, translation and status columns; drop other columns that are empty everywhere.
  const keep = cols.map((c, i) => i === 0 || c.title.startsWith(H.translation) || c.title === H.status || rows.some((r) => r[i] !== ''));
  return {
    header: cols.filter((_, i) => keep[i]).map((c) => c.title),
    rows: rows.map((r) => r.filter((_, i) => keep[i])),
    rtl: isRtlLanguage(src),
  };
}

// ───────────────────────── CSV ─────────────────────────

/** UTF-8 CSV with BOM (so Excel opens Arabic correctly), CRLF line ends. */
export function tableToCsv(t: Table, delimiter = ','): Uint8Array {
  const cell = (v: string) => (/[",\r\n;\t]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v);
  const text = [t.header, ...t.rows].map((r) => r.map(cell).join(delimiter)).join('\r\n') + '\r\n';
  const body = strToU8(text);
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf]);
  out.set(body, 3);
  return out;
}

// ───────────────────────── XLSX ─────────────────────────

const x = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  // characters not allowed in XML 1.0
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');

/** A minimal, valid Office Open XML workbook with one sheet (inline strings, bold header, frozen first row). */
export function tableToXlsx(t: Table, sheetName = 'Dictionary'): Uint8Array {
  const width = t.header.length;
  const widths = Array.from({ length: width }, (_, i) => {
    const len = Math.max(t.header[i].length, ...t.rows.slice(0, 500).map((r) => Math.min(60, (r[i] ?? '').length)));
    return Math.max(8, Math.min(60, len + 2));
  });
  const row = (cells: string[], r: number, style: number) => `<row r="${r}">${cells.map((v, c) => (v === ''
    ? ''
    : `<c r="${columnName(c)}${r}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${x(v)}</t></is></c>`)).join('')}</row>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"${t.rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${row(t.header, 1, 1)}${t.rows.map((r, i) => row(r, i + 2, 2)).join('')}</sheetData>
${width ? `<autoFilter ref="A1:${columnName(width - 1)}${t.rows.length + 1}"/>` : ''}
</worksheet>`;
  const name = x(sheetName.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets>
${width ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${name.replace(/'/g, "''")}'!$A$1:$${columnName(width - 1)}$${t.rows.length + 1}</definedName></definedNames>` : ''}
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(sheet),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3E3D6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`),
  };
  return zipSync(files, { level: 6 });
}

// Re-exported for tests: column letters round trip with the reader.
export { colIndex, columnName };
