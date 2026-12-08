/**
 * Phase 4: file readers, column mapping and conversion, duplicates, bulk edits,
 * table export (xlsx/csv round trip), template files, ePub and the import commit.
 * The xlsx/docx fixtures are written by independent tools (openpyxl, python-docx):
 * see tests/fixtures/import/make.py.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import {
  decodeText, detectDelimiter, detectKind, docxToGrid, ImportError, parseCsv, readCsv, readDocx, readXlsx, suggestDocxSplit, trimGrid,
} from '@shared/import/readers';
import {
  convertGrid, defaultImportOptions, guessMapping, looksLikeHeader, mergeEntry, newLanguages, sameHeadword, splitSenses, targetForHeader,
  type ImportContext,
} from '@shared/import/mapping';
import { buildMatcher, defaultFindOptions, replaceInEntry, setFieldInEntry } from '@shared/bulk';
import { entriesToTable, tableToCsv, tableToXlsx } from '@shared/export/table';
import { parseTemplateFile, templateToFile } from '@shared/templates/file';
import { emptyEntry, type EntryDoc } from '@shared/types';
import { BUILTIN_FIELDS, defaultSettings } from '../../src/main/db/defaults';
import { Project } from '../../src/main/db/Project';
import { applyVersions, commitImport } from '../../src/main/import';
import { buildJob } from '../../src/main/export/job';
import { buildEpub } from '../../src/main/export/epub';

const fixture = (n: string) => new Uint8Array(readFileSync(resolve(__dirname, '../fixtures/import', n)));
const fields = () => BUILTIN_FIELDS.map((b, i) => ({ id: b.key, builtin: true, visible: true, position: i, ...b }));
const ctx = (existing: ImportContext['existing'] = []): ImportContext => ({ settings: defaultSettings({ title: 't', author: '' }), fields: fields(), existing });
const enc = (s: string) => new TextEncoder().encode(s);

// ───────────────────────── readers ─────────────────────────

describe('readers', () => {
  it('detects the file kind from the bytes, not the name', () => {
    expect(detectKind(fixture('dictionary.xlsx'), 'x.csv')).toBe('xlsx');
    expect(detectKind(fixture('dictionary-bold.docx'), 'x.xlsx')).toBe('docx');
    expect(detectKind(fixture('utf8-semicolon.csv'), 'x.csv')).toBe('csv');
    expect(() => detectKind(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), 'old.xls')).toThrow(ImportError);
  });

  it('decodes UTF-8 with BOM, UTF-16 and Windows-1256', () => {
    expect(decodeText(fixture('utf8-semicolon.csv')).encoding).toBe('utf-8');
    const cp = decodeText(fixture('cp1256-tab.txt'));
    expect(cp.encoding).toBe('windows-1256');
    expect(cp.text).toContain('بيت\tmaison, élève');
    const u16 = new Uint8Array([0xff, 0xfe, ...Array.from('كتاب').flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8])]);
    expect(decodeText(u16)).toEqual({ text: 'كتاب', encoding: 'utf-16le' });
  });

  it('parses CSV per RFC 4180 and guesses the delimiter', () => {
    const { grid, delimiter } = readCsv(fixture('utf8-semicolon.csv'));
    expect(delimiter).toBe(';');
    expect(grid.rows).toEqual([
      ['الكلمة', 'الترجمة', 'ملاحظة'],
      ['كِتَاب', 'livre', 'نص فيه ; فاصلة\nوسطر ثانٍ'],
      ['قَلَم', 'crayon "à papier"', ''],
    ]);
    expect(readCsv(fixture('cp1256-tab.txt')).delimiter).toBe('\t');
    expect(detectDelimiter('a,b,c\n1,2,3\n')).toBe(',');
    expect(parseCsv('a,"b\r\nc"\r\n\r\nd,e', ',')).toEqual([['a', 'b\r\nc'], [''], ['d', 'e']]);
  });

  it('keeps blank rows inside the grid so row numbers match the spreadsheet', () => {
    expect(trimGrid([['', ''], ['a', ''], ['', ''], ['b', ''], ['', '']])).toEqual([[''], ['a'], [''], ['b']]);
  });

  it('reads xlsx: shared and rich strings, numbers, dates, booleans, several sheets', () => {
    const sheets = readXlsx(fixture('dictionary.xlsx'));
    expect(sheets.map((s) => s.name)).toEqual(['معجم', 'ملاحظات']);
    const [dict, notes] = sheets;
    expect(dict.rows[0][0]).toBe('الكلمة');
    expect(dict.rows[1].slice(0, 4)).toEqual(['كِتَاب', 'ك ت ب', 'اسم', 'livre ; ouvrage']);
    expect(dict.rows[6][3]).toBe('10');
    expect(dict.rows[7].every((c) => c === '')).toBe(true); // blank row 8 kept
    expect(dict.rows[9].slice(0, 5)).toEqual(['قَلَم', '', '', 'stylo', 'pen']); // rich text runs joined
    expect(notes.rows[0]).toEqual(['تاريخ', '2026-03-15']);
    expect(notes.rows[2]).toEqual(['0.3', 'TRUE']);
  });

  it('reads docx paragraphs (bold runs) and tables', () => {
    const bold = readDocx(fixture('dictionary-bold.docx'));
    const split = suggestDocxSplit(bold);
    expect(split.mode).toBe('bold');
    const g = docxToGrid(bold, split);
    expect(g.rows.map((r) => r[0])).toEqual(['أَب', 'أُمّ', 'بَاب', 'بَيْت']);
    expect(g.rows[0][1]).toContain('père, papa');

    const table = readDocx(fixture('dictionary-table.docx'));
    expect(suggestDocxSplit(table).mode).toBe('tables');
    expect(docxToGrid(table, { mode: 'tables' }).rows).toEqual([
      ['الكلمة', 'français', 'english'], ['شَمْس', 'soleil', 'sun'], ['قَمَر', 'lune', 'moon'], ['نَجْم', 'étoile', 'star'],
    ]);
  });

  it('refuses things that are not spreadsheets', () => {
    expect(() => readXlsx(enc('not a zip'))).toThrow(ImportError);
  });
});

// ───────────────────────── mapping & conversion ─────────────────────────

describe('mapping', () => {
  it('recognises column headers in Arabic, French and English', () => {
    const c = ctx();
    expect(targetForHeader('الكلمة', c)).toBe('headword');
    expect(targetForHeader('Racine', c)).toBe('root');
    expect(targetForHeader('الترجمة الفرنسية', c)).toBe('tr:fr');
    expect(targetForHeader('English', c)).toBe('tr:en');
    expect(targetForHeader('حاشية', c)).toBe('footnote');
    expect(targetForHeader('xyz', c)).toBeNull();
  });

  it('guesses the whole mapping of the workbook and the new languages', () => {
    const c = ctx();
    const rows = readXlsx(fixture('dictionary.xlsx'))[0].rows;
    expect(looksLikeHeader(rows, c)).toBe(true);
    const m = guessMapping(rows, c, true);
    expect(m).toEqual(['headword', 'root', 'field:pos', 'tr:fr', 'tr:en', 'ex:ar', 'ex:fr', 'footnote']);
    expect(newLanguages(m, c.settings)).toEqual(['en']);
    expect(looksLikeHeader([['كِتَاب', 'livre'], ['قَلَم', 'stylo']], c)).toBe(false);
  });

  it('compares headwords with and without diacritics', () => {
    expect(sameHeadword('كِتَاب', 'كِتَاب')).toBe('same');
    expect(sameHeadword('كتاب', 'كِتَاب')).toBe('possible');
    expect(sameHeadword('كِتَاب', 'كُتَّاب')).toBeNull();
    expect(sameHeadword('كتاب', 'كاتب')).toBeNull();
  });

  it('splits numbered senses and semicolon lists', () => {
    expect(splitSenses('1. livre 2. ouvrage', 'numbers')).toEqual(['livre', 'ouvrage']);
    expect(splitSenses('١) كتاب ٢) سفر', 'numbers')).toEqual(['كتاب', 'سفر']);
    expect(splitSenses('livre ; ouvrage', 'numbers')).toEqual(['livre ; ouvrage']);
    expect(splitSenses('livre ; ouvrage', 'semicolon')).toEqual(['livre', 'ouvrage']);
    expect(splitSenses('a; b', 'none')).toEqual(['a; b']);
  });

  it('converts the workbook: continuation rows, merges, duplicates, errors, new options', () => {
    const c = ctx([{ id: 'E1', headword: 'دَرَسَ', homonymNo: null }]);
    const rows = readXlsx(fixture('dictionary.xlsx'))[0].rows;
    const r = convertGrid(rows, guessMapping(rows, c, true), defaultImportOptions(), c);
    expect(r.stats).toMatchObject({ rows: 8, entries: 5, senses: 7, mergedInFile: 1, inProject: 1, errors: 1 });
    expect(r.drafts.map((d) => d.doc.headword)).toEqual(['كِتَاب', 'مَكْتَبَة', 'دَرَسَ', 'عَشَرَة', 'قَلَم']);

    const kitab = r.drafts[0];
    expect(kitab.rows).toEqual([2, 3, 6]); // row 3 continues it, row 6 («كتاب») merges into it
    expect(kitab.doc.root).toBe('ك ت ب');
    expect(kitab.doc.fields.pos).toBe('noun'); // «اسم» matched to the option code
    expect(kitab.doc.senses.map((s) => s.translations.map((t) => t.text))).toEqual([['livre ; ouvrage', 'book'], ['écrit', 'writing'], ['livre', 'book']]);
    expect(kitab.doc.senses[0].examples[0].texts).toEqual({ ar: 'قرأتُ الكتاب', fr: "J'ai lu le livre" });
    expect(kitab.doc.footnotes.map((f) => f.text)).toEqual(['جمعه كُتُب']);

    expect(r.drafts[2].dupOf).toBe('E1');
    expect(r.newOptions).toEqual({ pos: ['عدد'] });
    expect(r.issues.map((i) => [i.row, i.code])).toEqual([[5, 'duplicateInProject'], [6, 'duplicateInFile'], [7, 'unknownOption'], [9, 'noHeadword']]);
  });

  it('merges two entries without duplicating identical senses', () => {
    const a = emptyEntry(['fr'], 'بَاب'); a.senses[0].translations[0].text = 'porte';
    const b = emptyEntry(['fr'], 'باب'); b.senses[0].translations[0].text = 'porte';
    b.footnotes = [{ id: 'f', text: 'ج أبواب' }];
    const m = mergeEntry(a, b);
    expect(m.id).toBe(a.id);
    expect(m.headword).toBe('بَاب');
    expect(m.senses).toHaveLength(1);
    expect(m.footnotes.map((f) => f.text)).toEqual(['ج أبواب']);
  });
});

// ───────────────────────── bulk edits ─────────────────────────

describe('bulk edit', () => {
  const doc = (): EntryDoc => {
    const e = emptyEntry(['fr'], 'كِتَاب');
    e.senses[0].translations[0].text = 'livre, petit livre';
    e.senses[0].definition = 'مجموعة صحف';
    return e;
  };

  it('ignores Arabic diacritics when asked', () => {
    const re = buildMatcher({ ...defaultFindOptions(), find: 'كتاب' }) as RegExp;
    expect('كِتَاب'.match(re)?.[0]).toBe('كِتَاب');
    const strict = buildMatcher({ ...defaultFindOptions(), find: 'كتاب', ignoreMarks: false }) as RegExp;
    expect(strict.test('كِتَاب')).toBe(false);
  });

  it('whole words, case and regular expressions', () => {
    const whole = buildMatcher({ ...defaultFindOptions(), find: 'livre', wholeWord: true }) as RegExp;
    expect('livres livre'.replace(whole, 'X')).toBe('livres X');
    const cased = buildMatcher({ ...defaultFindOptions(), find: 'Livre', matchCase: true }) as RegExp;
    expect(cased.test('livre')).toBe(false);
    expect(buildMatcher({ ...defaultFindOptions(), find: '(', regex: true })).toHaveProperty('error');
    expect(buildMatcher({ ...defaultFindOptions(), find: 'a*', regex: true })).toHaveProperty('error'); // matches the empty string
    expect(buildMatcher({ ...defaultFindOptions(), find: '' })).toBeNull();
  });

  it('replaces in the chosen parts of an entry only', () => {
    const o = { ...defaultFindOptions(), find: 'livre', replace: 'ouvrage', targets: ['translation' as const] };
    const r = replaceInEntry(doc(), buildMatcher(o) as RegExp, o);
    expect(r.hits).toHaveLength(1); // one hit per changed text
    expect(r.doc!.senses[0].translations[0].text).toBe('ouvrage, petit ouvrage');
    const none = { ...o, targets: ['definition' as const] };
    expect(replaceInEntry(doc(), buildMatcher(none) as RegExp, none).doc).toBeNull();
  });

  it('never empties a headword', () => {
    const o = { ...defaultFindOptions(), find: 'كتاب', replace: '', targets: ['headword' as const] };
    expect(replaceInEntry(doc(), buildMatcher(o) as RegExp, o).doc).toBeNull();
  });

  it('sets a field on many entries, optionally only where empty', () => {
    const f = fields();
    const e = doc();
    expect(setFieldInEntry(e, { target: 'status', value: 'approved', mode: 'set', onlyEmpty: false }, f)?.status).toBe('approved');
    expect(setFieldInEntry(e, { target: 'status', value: 'draft', mode: 'set', onlyEmpty: false }, f)).toBeNull();
    const withPos = setFieldInEntry(e, { target: 'field:pos', value: 'noun', mode: 'set', onlyEmpty: true }, f)!;
    expect(withPos.fields.pos).toBe('noun');
    expect(setFieldInEntry(withPos, { target: 'field:pos', value: 'verb', mode: 'set', onlyEmpty: true }, f)).toBeNull();
    expect(setFieldInEntry(withPos, { target: 'field:pos', value: '', mode: 'clear', onlyEmpty: false }, f)!.fields.pos ?? '').toBe('');
  });
});

// ───────────────────────── table export round trip ─────────────────────────

describe('table export', () => {
  it('xlsx and csv exports read back into the same entries', () => {
    const c = ctx();
    const src = readXlsx(fixture('dictionary.xlsx'))[0].rows;
    const drafts = convertGrid(src, guessMapping(src, c, true), defaultImportOptions(), c).drafts.map((d) => d.doc);
    const settings = { ...c.settings, languages: [...c.settings.languages, { code: 'en', role: 'target' as const, position: 9 }] };
    const table = entriesToTable(drafts, settings, c.fields);
    expect(table.rtl).toBe(true);

    const c2 = { ...c, settings };
    const shape = (docs: EntryDoc[]) => docs.map((d) => [d.headword, d.root, d.fields.pos ?? '', d.senses.map((s) => s.translations.map((t) => t.text).filter(Boolean).join('/')).join('|'), d.footnotes.length]);

    const sheet = readXlsx(tableToXlsx(table))[0];
    const back = convertGrid(sheet.rows, guessMapping(sheet.rows, c2, true), defaultImportOptions(), c2);
    expect(back.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(shape(back.drafts.map((d) => d.doc))).toEqual(shape(drafts));
    expect(back.drafts[0].doc.senses[0].examples[0].texts).toEqual(drafts[0].senses[0].examples[0].texts);

    const csv = readCsv(tableToCsv(table));
    expect(csv.encoding).toBe('utf-8');
    const back2 = convertGrid(csv.grid.rows, guessMapping(csv.grid.rows, c2, true), defaultImportOptions(), c2);
    expect(shape(back2.drafts.map((d) => d.doc))).toEqual(shape(drafts));
  });

  it('writes a right-to-left sheet with a frozen header', () => {
    const files = unzipSync(tableToXlsx({ header: ['الكلمة'], rows: [['كتاب']], rtl: true }));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toMatch(/<pane[^>]*ySplit="1"[^>]*state="frozen"/);
  });
});

// ───────────────────────── template files ─────────────────────────

describe('template files', () => {
  const tpl = { id: 'x', kind: 'interior' as const, name: 'قالبي', data: { page: { preset: 'A5' } } };

  it('round-trips and drops the id', () => {
    const back = parseTemplateFile(templateToFile(tpl as never));
    expect(back).toEqual({ kind: 'interior', name: 'قالبي', data: { page: { preset: 'A5' } } });
  });

  it('rejects other files', () => {
    expect(() => parseTemplateFile('nope')).toThrow('not-json');
    expect(() => parseTemplateFile('{"a":1}')).toThrow('not-template');
    expect(() => parseTemplateFile(JSON.stringify({ format: 'lexicon-studio-template', version: 99, kind: 'interior', name: 'n', data: {} }))).toThrow('version');
    expect(() => parseTemplateFile(JSON.stringify({ format: 'lexicon-studio-template', version: 1, kind: 'logo', name: 'n', data: {} }))).toThrow('kind');
  });
});

// ───────────────────────── project: commit, undo, ePub ─────────────────────────

describe('import into a project', () => {
  let dir: string;
  let p: Project;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lexi-')); p = Project.create(join(dir, 't.lexproj'), { title: 'T' }); });
  afterEach(() => { p.close(); rmSync(dir, { recursive: true, force: true }); });

  const existing = () => {
    const e = emptyEntry(['fr'], 'دَرَسَ');
    e.senses[0].translations[0].text = 'étudier';
    return p.saveEntry(e);
  };
  const convert = () => {
    const c: ImportContext = { settings: p.settings, fields: p.listFields(), existing: p.listEntries() };
    const rows = readXlsx(fixture('dictionary.xlsx'))[0].rows;
    const mapping = guessMapping(rows, c, true);
    return { r: convertGrid(rows, mapping, defaultImportOptions(), c), langs: newLanguages(mapping, c.settings) };
  };

  it('merges, adds the new language and option, and undoes as one batch', () => {
    const d = existing();
    const { r, langs } = convert();
    const res = commitImport(p, { drafts: r.drafts, policy: 'merge', newOptions: r.newOptions, newLanguages: langs });
    expect(res).toMatchObject({ added: 4, merged: 1, skipped: 0 });
    expect(p.listEntries()).toHaveLength(5);
    expect(p.settings.languages.some((l) => l.code === 'en')).toBe(true);
    expect(p.listFields().find((f) => f.key === 'pos')!.options).toContain('عدد');
    const merged = p.getEntry(d.id)!;
    expect(merged.senses.map((s) => s.translations.find((t) => t.lang === 'fr')?.text)).toEqual(['étudier']);
    expect(merged.senses[0].translations.find((t) => t.lang === 'en')?.text).toBe('to study');

    applyVersions(p, res.changes.map((c) => ({ id: c.entryId, doc: c.before })));
    expect(p.listEntries().map((e) => e.headword)).toEqual(['دَرَسَ']);
    expect(p.getEntry(d.id)!.senses[0].translations.find((t) => t.lang === 'en')?.text ?? '').toBe('');
    applyVersions(p, res.changes.map((c) => ({ id: c.entryId, doc: c.after })));
    expect(p.listEntries()).toHaveLength(5);
  });

  it('skip, homonym and replace policies', () => {
    const d = existing();
    let { r } = convert();
    expect(commitImport(p, { drafts: r.drafts, policy: 'skip', newOptions: r.newOptions, newLanguages: ['en'] })).toMatchObject({ added: 4, skipped: 1 });
    expect(p.getEntry(d.id)!.senses[0].translations.find((t) => t.lang === 'en')?.text ?? '').toBe('');

    ({ r } = convert());
    const dup = r.drafts.filter((x) => x.dupOf === d.id);
    commitImport(p, { drafts: dup, policy: 'homonym', newOptions: {}, newLanguages: [] });
    const darasa = p.listEntries().filter((e) => e.headword === 'دَرَسَ').map((e) => e.homonymNo).sort();
    expect(darasa).toEqual([1, 2]);

    ({ r } = convert());
    const one = r.drafts.find((x) => x.doc.headword === 'قَلَم')!;
    const res = commitImport(p, { drafts: [one], policy: 'replace', newOptions: {}, newLanguages: [] });
    expect(res.replaced).toBe(1);
    expect(p.listEntries().filter((e) => e.headword === 'قَلَم')).toHaveLength(1);
  });

  it('exports an ePub with the mimetype first and stored, a nav and one file per letter', () => {
    const { r, langs } = convert();
    commitImport(p, { drafts: r.drafts, policy: 'merge', newOptions: r.newOptions, newLanguages: langs });
    const job = buildJob(p, { format: 'epub', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true, cropMarks: false, bleed: 0 });
    const bytes = buildEpub(job, { assetsDir: join(dir, 'none'), loadFont: () => null, loadMedia: () => null });
    expect(strFromU8(bytes.subarray(30, 58))).toBe('mimetypeapplication/epub+zip');
    expect(bytes[8] | (bytes[9] << 8)).toBe(0); // stored, not deflated
    const files = unzipSync(bytes);
    const opf = strFromU8(files['OEBPS/content.opf']);
    expect(opf).toContain('page-progression-direction="rtl"');
    expect(opf).toContain('properties="nav"');
    const xhtml = Object.keys(files).filter((k) => k.endsWith('.xhtml'));
    expect(xhtml.length).toBeGreaterThanOrEqual(4);
    const all = xhtml.map((k) => strFromU8(files[k])).join('\n');
    for (const h of ['كِتَاب', 'مَكْتَبَة', 'دَرَسَ', 'قَلَم']) expect(all).toContain(h);
    expect(all).toContain('epub:type="footnote"');
  });
});
