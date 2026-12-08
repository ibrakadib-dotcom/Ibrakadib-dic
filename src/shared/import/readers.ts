/**
 * Readers for the files a dictionary can be imported from. Each turns a file
 * into one or more grids (rows × columns of plain text) that the mapping
 * screen then matches to entry fields.
 *
 *   CSV / TSV / TXT  delimiter and encoding detection (UTF-8, UTF-16, Windows-1256)
 *   XLSX             every sheet, shared/inline strings, numbers, booleans, dates
 *   DOCX             tables, or paragraphs split at bold text or a separator
 *
 * No third-party dependencies: OOXML parts are unzipped with fflate and read
 * with the small XML reader in ./xml.ts.
 */
import { unzipSync, strFromU8 } from 'fflate';
import { attr, descendants, elements, kid, kids, local, parseXml, textOf, type XEl } from './xml';

export interface Grid {
  name: string;
  rows: string[][];
}

export type SourceKind = 'csv' | 'xlsx' | 'docx';

export interface ImportSource {
  path: string;
  name: string;
  kind: SourceKind;
  /** csv / xlsx: one grid per sheet. */
  grids: Grid[];
  /** docx: paragraphs and tables (the renderer turns them into a grid). */
  docx: DocxContent | null;
  encoding?: string;
  delimiter?: string;
}

export class ImportError extends Error {
  constructor(public code: 'xls' | 'format' | 'empty' | 'encrypted', message: string) { super(message); }
}

/** Limit protecting the UI from absurd inputs (a dictionary is rarely above 100k rows). */
export const MAX_ROWS = 200_000;

// ───────────────────────── detection ─────────────────────────

/** Unzip, reporting a damaged or non-zip file as a format error. */
function unzipOrFail(data: Uint8Array, opts?: Parameters<typeof unzipSync>[1]): Record<string, Uint8Array> {
  try {
    return opts ? unzipSync(data, opts) : unzipSync(data);
  } catch {
    throw new ImportError('format', 'Damaged or unsupported file');
  }
}

export function detectKind(data: Uint8Array, fileName = ''): SourceKind {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0) {
    // OLE2: legacy .xls/.doc, or an encrypted OOXML file
    throw new ImportError(ext === 'xls' || ext === 'doc' ? 'xls' : 'encrypted', 'Legacy or encrypted Office file');
  }
  if (data[0] === 0x50 && data[1] === 0x4b) {
    const names = Object.keys(unzipOrFail(data, { filter: (f) => f.name === 'xl/workbook.xml' || f.name === 'word/document.xml' }));
    if (names.includes('xl/workbook.xml')) return 'xlsx';
    if (names.includes('word/document.xml')) return 'docx';
    throw new ImportError('format', 'Unknown zip-based file');
  }
  return 'csv';
}

// ───────────────────────── text & CSV ─────────────────────────

/**
 * Decode a text file: BOM → UTF-8/UTF-16; otherwise strict UTF-8, falling
 * back to Windows-1256 (what Excel writes for Arabic CSV on Windows; it also
 * covers the accented letters of French).
 */
export function decodeText(data: Uint8Array): { text: string; encoding: string } {
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(data.subarray(3)), encoding: 'utf-8' };
  if (data[0] === 0xff && data[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(data.subarray(2)), encoding: 'utf-16le' };
  if (data[0] === 0xfe && data[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(data.subarray(2)), encoding: 'utf-16be' };
  // UTF-16 without BOM: many zero bytes in alternate positions
  let z0 = 0, z1 = 0;
  const n = Math.min(data.length, 2000);
  for (let i = 0; i < n; i++) if (data[i] === 0) (i % 2 ? z1++ : z0++);
  if (z1 > n / 6 && z0 < n / 50) return { text: new TextDecoder('utf-16le').decode(data), encoding: 'utf-16le' };
  if (z0 > n / 6 && z1 < n / 50) return { text: new TextDecoder('utf-16be').decode(data), encoding: 'utf-16be' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(data), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1256').decode(data), encoding: 'windows-1256' };
  }
}

const DELIMITERS = [',', ';', '\t', '|'];

/** The delimiter giving the most consistent non-zero column count over the first lines. */
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  let best = ',', bestScore = -1;
  for (const d of DELIMITERS) {
    const counts = lines.map((l) => parseCsv(l, d)[0]?.length ?? 1);
    const freq = new Map<number, number>();
    for (const c of counts) freq.set(c, (freq.get(c) ?? 0) + 1);
    const [cols, times] = [...freq.entries()].sort((a, b) => b[1] - a[1])[0] ?? [1, 0];
    if (cols < 2) continue;
    const score = times * 10 + cols + (d === '\t' ? 0.5 : 0);
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

/** RFC 4180 parser: quoted fields with doubled quotes and embedded newlines. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field.trim() === '') { quoted = true; field = ''; i++; continue; }
    if (ch === delimiter) { row.push(field); field = ''; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      if (rows.length >= MAX_ROWS) return rows;
      continue;
    }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function readCsv(data: Uint8Array, name = 'CSV', delimiter?: string): { grid: Grid; encoding: string; delimiter: string } {
  const { text, encoding } = decodeText(data);
  const d = delimiter ?? detectDelimiter(text);
  const rows = parseCsv(text, d).map((r) => r.map((c) => c.trim()));
  return { grid: { name, rows: trimGrid(rows) }, encoding, delimiter: d };
}

/**
 * Drop trailing empty rows and columns and pad rows to the same width.
 * Empty rows inside the data are kept so row numbers match the spreadsheet.
 */
export function trimGrid(rows: string[][]): string[][] {
  let end = rows.length;
  while (end > 0 && !rows[end - 1].some((c) => c !== '')) end--;
  const out = rows.slice(0, end);
  const width = out.reduce((w, r) => {
    let last = r.length - 1;
    while (last >= 0 && r[last] === '') last--;
    return Math.max(w, last + 1);
  }, 0);
  return out.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
}

// ───────────────────────── XLSX ─────────────────────────

const zipText = (files: Record<string, Uint8Array>, path: string) => (files[path] ? strFromU8(files[path]) : null);

function resolveTarget(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
}

/** Column letters → zero-based index (A → 0, AA → 26). */
export function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function dateStyles(files: Record<string, Uint8Array>): Set<number> {
  const xml = zipText(files, 'xl/styles.xml');
  const out = new Set<number>();
  if (!xml) return out;
  const doc = parseXml(xml);
  const custom = new Map<number, string>();
  const fmts = kid(doc, 'numFmts');
  for (const f of fmts ? kids(fmts, 'numFmt') : []) custom.set(Number(attr(f, 'numFmtId')), attr(f, 'formatCode') ?? '');
  const xfs = kid(doc, 'cellXfs');
  (xfs ? kids(xfs, 'xf') : []).forEach((xf, i) => {
    const id = Number(attr(xf, 'numFmtId') ?? 0);
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if (BUILTIN_DATE_FORMATS.has(id) || (custom.has(id) && /[dy]|m{1,4}(?![^;]*[hs])/i.test(code) && !/^[#0.,%\s]*$/.test(code))) out.add(i);
  });
  return out;
}

function serialToDate(n: number): string {
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? String(n) : d.toISOString().slice(0, 10);
}

/** Number as text without float noise (0.30000000000000004 → 0.3). */
const numText = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Number(n.toPrecision(15))) : v;
};

/** Text of a shared/inline string item, without phonetic runs. */
function stringItem(si: XEl): string {
  let s = '';
  for (const c of elements(si)) {
    const n = local(c.name);
    if (n === 't') s += textOf(c);
    else if (n === 'r') for (const t of kids(c, 't')) s += textOf(t);
  }
  return s;
}

export function readXlsx(data: Uint8Array): Grid[] {
  const files = unzipOrFail(data);
  const wbXml = zipText(files, 'xl/workbook.xml');
  if (!wbXml) throw new ImportError('format', 'Not an Excel workbook');
  const wb = parseXml(wbXml);
  const rels = new Map<string, string>();
  const relXml = zipText(files, 'xl/_rels/workbook.xml.rels');
  if (relXml) for (const r of kids(parseXml(relXml), 'Relationship')) rels.set(attr(r, 'Id') ?? '', resolveTarget('xl/workbook.xml', attr(r, 'Target') ?? ''));

  const ssXml = zipText(files, 'xl/sharedStrings.xml');
  const shared = ssXml ? kids(parseXml(ssXml), 'si').map(stringItem) : [];
  const dates = dateStyles(files);

  const sheetsEl = kid(wb, 'sheets');
  const grids: Grid[] = [];
  (sheetsEl ? kids(sheetsEl, 'sheet') : []).forEach((s, i) => {
    const path = rels.get(attr(s, 'id') ?? '') ?? `xl/worksheets/sheet${i + 1}.xml`;
    const xml = zipText(files, path);
    if (!xml) return;
    const sheet = parseXml(xml);
    const sheetData = kid(sheet, 'sheetData');
    const rows: string[][] = [];
    let rowNo = 0;
    for (const r of sheetData ? kids(sheetData, 'row') : []) {
      const rn = Number(attr(r, 'r') ?? rowNo + 1);
      while (rowNo < rn - 1 && rows.length < MAX_ROWS) { rows.push([]); rowNo++; }
      rowNo = rn;
      const row: string[] = [];
      let col = 0;
      for (const c of kids(r, 'c')) {
        const ref = attr(c, 'r');
        if (ref) col = colIndex(ref);
        const t = attr(c, 't') ?? 'n';
        const v = kid(c, 'v');
        const raw = v ? textOf(v) : '';
        let text = '';
        if (t === 's') text = shared[Number(raw)] ?? '';
        else if (t === 'inlineStr') { const is = kid(c, 'is'); text = is ? stringItem(is) : ''; }
        else if (t === 'b') text = raw === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'str' || t === 'e') text = raw;
        else if (raw !== '') text = dates.has(Number(attr(c, 's') ?? -1)) ? serialToDate(Number(raw)) : numText(raw);
        while (row.length < col) row.push('');
        row[col] = text.replace(/\r\n?/g, '\n').trim();
        col++;
      }
      rows.push(row);
      if (rows.length >= MAX_ROWS) break;
    }
    grids.push({ name: attr(s, 'name') ?? `Sheet${i + 1}`, rows: trimGrid(rows) });
  });
  return grids;
}

// ───────────────────────── DOCX ─────────────────────────

export interface DocRun { text: string; bold: boolean; italic: boolean }
export interface DocParagraph { runs: DocRun[]; style: string; heading: boolean }
export interface DocxContent { paragraphs: DocParagraph[]; tables: string[][][] }

const on = (el: XEl | undefined) => {
  if (!el) return undefined;
  const v = attr(el, 'val');
  return v === undefined || !['0', 'false', 'off', 'none'].includes(v);
};

interface StyleInfo { bold?: boolean; italic?: boolean; basedOn?: string; heading: boolean }

function readStyles(files: Record<string, Uint8Array>): Map<string, StyleInfo> {
  const out = new Map<string, StyleInfo>();
  const xml = zipText(files, 'word/styles.xml');
  if (!xml) return out;
  for (const s of kids(parseXml(xml), 'style')) {
    const rPr = kid(s, 'rPr');
    const name = attr(kid(s, 'name') ?? s, 'val') ?? '';
    const pPr = kid(s, 'pPr');
    const outline = pPr && kid(pPr, 'outlineLvl');
    out.set(attr(s, 'styleId') ?? '', {
      bold: rPr ? on(kid(rPr, 'b')) ?? on(kid(rPr, 'bCs')) : undefined,
      italic: rPr ? on(kid(rPr, 'i')) ?? on(kid(rPr, 'iCs')) : undefined,
      basedOn: attr(kid(s, 'basedOn') ?? s, 'val'),
      heading: /^(heading|title|titre|عنوان)/i.test(name) || !!outline,
    });
  }
  return out;
}

function styleProp(styles: Map<string, StyleInfo>, id: string | undefined, prop: 'bold' | 'italic' | 'heading'): boolean | undefined {
  for (let i = 0; id && i < 10; i++) {
    const s = styles.get(id);
    if (!s) return undefined;
    if (s[prop] !== undefined && (prop !== 'heading' || s.heading)) return s[prop];
    id = s.basedOn;
  }
  return undefined;
}

/** Runs of a paragraph, honouring direct formatting and character/paragraph styles. */
function paragraphRuns(p: XEl, styles: Map<string, StyleInfo>, pStyle: string | undefined): DocRun[] {
  const runs: DocRun[] = [];
  const pBold = styleProp(styles, pStyle, 'bold') ?? false;
  const pItalic = styleProp(styles, pStyle, 'italic') ?? false;
  const walk = (el: XEl) => {
    for (const c of elements(el)) {
      const n = local(c.name);
      if (n === 'r') {
        const rPr = kid(c, 'rPr');
        const rStyle = rPr && attr(kid(rPr, 'rStyle') ?? rPr, 'val');
        const bold = (rPr && (on(kid(rPr, 'b')) ?? on(kid(rPr, 'bCs')))) ?? styleProp(styles, rStyle, 'bold') ?? pBold;
        const italic = (rPr && (on(kid(rPr, 'i')) ?? on(kid(rPr, 'iCs')))) ?? styleProp(styles, rStyle, 'italic') ?? pItalic;
        let text = '';
        for (const t of elements(c)) {
          const tn = local(t.name);
          if (tn === 't') text += textOf(t);
          else if (tn === 'tab') text += '\t';
          else if (tn === 'br' || tn === 'cr') text += '\n';
          else if (tn === 'noBreakHyphen') text += '-';
        }
        if (!text) continue;
        const last = runs[runs.length - 1];
        if (last && last.bold === bold && last.italic === italic) last.text += text;
        else runs.push({ text, bold, italic });
      } else if (n === 'del' || n === 'pPr' || n === 'rPr' || n === 'instrText') {
        continue;
      } else if (n !== 'tbl') {
        walk(c); // hyperlink, ins, smartTag, sdt, sdtContent, …
      }
    }
  };
  walk(p);
  return runs;
}

export function readDocx(data: Uint8Array): DocxContent {
  const files = unzipOrFail(data);
  const xml = zipText(files, 'word/document.xml');
  if (!xml) throw new ImportError('format', 'Not a Word document');
  const styles = readStyles(files);
  const doc = parseXml(xml);
  const body = kid(doc, 'body') ?? doc;
  const paragraphs: DocParagraph[] = [];
  const tables: string[][][] = [];

  const para = (p: XEl): DocParagraph => {
    const pPr = kid(p, 'pPr');
    const style = pPr ? attr(kid(pPr, 'pStyle') ?? pPr, 'val') ?? '' : '';
    const outline = pPr && kid(pPr, 'outlineLvl');
    return { runs: paragraphRuns(p, styles, style || undefined), style, heading: !!outline || !!styleProp(styles, style, 'heading') };
  };

  const walk = (el: XEl) => {
    for (const c of elements(el)) {
      const n = local(c.name);
      if (n === 'p') paragraphs.push(para(c));
      else if (n === 'tbl') {
        const rows = kids(c, 'tr').map((tr) =>
          kids(tr, 'tc').map((tc) => descendants(tc, 'p').map((p) => para(p).runs.map((r) => r.text).join('')).join('\n').trim()));
        tables.push(trimGrid(rows));
      } else if (n !== 'sectPr') walk(c); // sdt, customXml, …
    }
  };
  walk(body);
  return { paragraphs, tables };
}

export type DocxSplit =
  | { mode: 'tables' }
  | { mode: 'bold' }
  | { mode: 'separator'; separator: string; firstOnly: boolean };

/** Text of a paragraph. */
export const paragraphText = (p: DocParagraph) => p.runs.map((r) => r.text).join('');

/** Single letters or headings used as chapter titles are not entries. */
function isChapterHeading(p: DocParagraph): boolean {
  const t = paragraphText(p).trim();
  return p.heading || /^[\p{L}](\s*[-–—]\s*[\p{L}])?$/u.test(t);
}

/**
 * Turn the document into a grid:
 *   tables     all table rows (header row of the first table kept);
 *   bold       column 1 = leading bold text (the headword), column 2 = the rest;
 *   separator  split each paragraph at a separator (tab, " - ", ":", "=", …).
 */
export function docxToGrid(doc: DocxContent, split: DocxSplit): Grid {
  if (split.mode === 'tables') return { name: 'Word', rows: trimGrid(doc.tables.flat()) };
  const rows: string[][] = [];
  for (const p of doc.paragraphs) {
    const text = paragraphText(p).trim();
    if (!text || isChapterHeading(p)) continue;
    if (split.mode === 'bold') {
      let i = 0;
      while (i < p.runs.length && !p.runs[i].text.trim()) i++;
      let head = '';
      while (i < p.runs.length && p.runs[i].bold) head += p.runs[i++].text;
      const rest = p.runs.slice(i).map((r) => r.text).join('');
      rows.push(head.trim() ? [head.trim(), rest.replace(/^[\s:–—-]+/, '').trim()] : ['', text]);
    } else {
      const sep = split.separator;
      if (!sep) { rows.push([text]); continue; }
      const i = text.indexOf(sep);
      rows.push(i < 0 ? [text] : split.firstOnly ? [text.slice(0, i), text.slice(i + sep.length)].map((s) => s.trim()) : text.split(sep).map((s) => s.trim()));
    }
    if (rows.length >= MAX_ROWS) break;
  }
  return { name: 'Word', rows: trimGrid(rows) };
}

/** Suggest how to split a Word document: tables if any, else bold headwords if common, else a separator. */
export function suggestDocxSplit(doc: DocxContent): DocxSplit {
  if (doc.tables.some((t) => t.length > 2)) return { mode: 'tables' };
  const paras = doc.paragraphs.filter((p) => paragraphText(p).trim() && !isChapterHeading(p)).slice(0, 200);
  const boldStart = paras.filter((p) => {
    const first = p.runs.find((r) => r.text.trim());
    return first?.bold && p.runs.some((r) => !r.bold && r.text.trim());
  }).length;
  if (paras.length && boldStart / paras.length > 0.6) return { mode: 'bold' };
  for (const separator of ['\t', ' = ', ' : ', ': ', ' – ', ' — ', ' - ', '|', ';']) {
    const hits = paras.filter((p) => paragraphText(p).includes(separator)).length;
    if (paras.length && hits / paras.length > 0.6) return { mode: 'separator', separator, firstOnly: separator !== '\t' && separator !== '|' };
  }
  return { mode: 'separator', separator: '\t', firstOnly: false };
}
