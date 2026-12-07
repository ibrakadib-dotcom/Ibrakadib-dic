/**
 * Layout model tests: settings, ISBN, reverse index, the publication plan
 * (sections, chapters, footnotes, TOC anchors) and the Word export.
 * The paginator itself needs a browser; it is covered by tests/e2e/layout.mjs.
 */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { defaultSettings } from '../../src/main/db/defaults';
import { buildDocx } from '../../src/main/export/docx';
import { buildPlan, type PlanInput } from '@shared/layout/plan';
import { buildReverseIndex } from '@shared/layout/reverseIndex';
import { defaultFrontMatter, defaultLayout, isValidIsbn, mergeFrontMatter, mergeLayout } from '@shared/layout/settings';
import { entryChapter, entrySortKey, type CollationSettings } from '@shared/lang/sortKey';
import { emptyEntry, newId, type EntryDoc } from '@shared/types';
import { defaultCover } from '@shared/layout/cover';

const settings = defaultSettings({ title: 'معجم', author: 'م. ك.' });
const coll: CollationSettings = { lang: 'ar', sortMode: 'alphabetical', ignoreArticle: true, backwardAccents: false };

function entry(hw: string, fr: string, en = '', footnote = ''): EntryDoc {
  const e = emptyEntry(['fr', 'en'], hw);
  e.senses[0].translations = [{ id: newId(), lang: 'fr', text: fr }, ...(en ? [{ id: newId(), lang: 'en', text: en }] : [])];
  if (footnote) e.footnotes = [{ id: newId(), text: footnote }];
  e.chapter = entryChapter(e, coll);
  return e;
}

const words = [
  entry('كِتَاب', 'livre, ouvrage', 'book', 'جمعه كتب'),
  entry('بَاب', 'porte', 'door'),
  entry('مَكْتَبَة', 'bibliothèque; librairie', 'library'),
  entry('الشَّمْس', 'soleil', 'sun'),
  entry('أَمْر', 'ordre', 'order'),
  entry('سِفْر', 'livre', 'book'),
].sort((a, b) => (entrySortKey(a, coll) < entrySortKey(b, coll) ? -1 : 1));

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  settings, fields: [], layout: defaultLayout('ar'), frontMatter: { ...defaultFrontMatter('معجم', 'م. ك.'), reverseIndexes: ['fr'] },
  entries: words, media: [], includeFrontMatter: true, includeIndexes: true, ...over,
});

describe('layout settings', () => {
  it('validates ISBN-10 and ISBN-13 check digits', () => {
    expect(isValidIsbn('978-0-306-40615-7')).toBe(true);
    expect(isValidIsbn('978 0 306 40615 6')).toBe(false);
    expect(isValidIsbn('0-306-40615-2')).toBe(true);
    expect(isValidIsbn('0-8044-2957-X')).toBe(true);
    expect(isValidIsbn('12345')).toBe(false);
  });

  it('fills keys missing from older stored settings', () => {
    const l = mergeLayout({ columns: 3, margins: { top: 20 } } as never, 'ar');
    expect(l.columns).toBe(3);
    expect(l.margins).toEqual({ ...defaultLayout('ar').margins, top: 20 });
    expect(l.numbering.body).toBe('arabic-indic');
    expect(mergeLayout(null, 'fr').numbering.body).toBe('western');
    expect(mergeFrontMatter({ isbn: 'x' }, 'T').title).toBe('T');
  });
});

describe('reverse index', () => {
  const ix = buildReverseIndex(words, 'fr');
  it('splits multiple equivalents and sorts with French collation', () => {
    expect(ix.map((i) => i.text)).toEqual(['bibliothèque', 'librairie', 'livre', 'ordre', 'ouvrage', 'porte', 'soleil']);
  });
  it('merges identical words and keeps every source entry once', () => {
    const livre = ix.find((i) => i.text === 'livre')!;
    expect(livre.refs.map((r) => r.headword).sort()).toEqual(['سِفْر', 'كِتَاب'].sort());
    expect(ix.find((i) => i.text === 'bibliothèque')!.chapter).toBe('B');
  });
});

describe('publication plan', () => {
  it('orders front matter, body and reverse indexes', () => {
    const plan = buildPlan(input());
    expect(plan.bookDir).toBe('rtl');
    expect(plan.sections.map((s) => s.kind)).toEqual([...plan.sections.filter((s) => s.kind === 'front').map(() => 'front'), 'body', 'back']);
    expect(plan.sections.some((s) => s.key === 'title')).toBe(true);
    expect(plan.sections.at(-1)!.key).toBe('index-fr');
  });

  it('starts a chapter at every new letter, with TOC anchors', () => {
    const plan = buildPlan(input());
    const body = plan.sections.find((s) => s.kind === 'body')!;
    const chapters = body.blocks.filter((b) => b.kind === 'chapter').map((b) => b.chapter);
    expect(chapters).toEqual(['أ', 'ب', 'س', 'ش', 'ك', 'م']);
    expect(plan.chapters).toEqual(chapters);
    const toc = plan.sections.find((s) => s.key === 'toc')!;
    expect(toc.blocks.some((b) => b.html.includes('data-toc="chapter:ك"'))).toBe(true);
  });

  it('keeps entries in dictionary order and attaches footnotes to their entry', () => {
    const body = buildPlan(input()).sections.find((s) => s.kind === 'body')!;
    const entries = body.blocks.filter((b) => b.kind === 'entry');
    expect(entries.map((b) => b.guide)).toEqual(words.map((w) => w.headword));
    const kitab = entries.find((b) => b.guide === 'كِتَاب')!;
    expect(kitab.footnotes).toHaveLength(1);
    expect(kitab.html).toContain('lx-fnref');
  });

  it('honours front-matter switches', () => {
    const plan = buildPlan(input({ frontMatter: { ...defaultFrontMatter('t'), titlePage: false, toc: false, copyrightPage: false, symbols: false } }));
    expect(plan.sections.filter((s) => s.kind === 'front')).toHaveLength(0);
    expect(buildPlan(input({ includeFrontMatter: false, includeIndexes: false })).sections.map((s) => s.kind)).toEqual(['body']);
  });

  it('continues a chapter in partial previews', () => {
    const fromBa = words.filter((w) => w.chapter !== 'أ');
    const body = buildPlan(input({ entries: fromBa, continuesChapter: 'ب', includeFrontMatter: false, includeIndexes: false })).sections[0];
    expect(body.blocks[0].kind).toBe('entry');
    expect(body.blocks.filter((b) => b.kind === 'chapter').map((b) => b.chapter)).toEqual(['س', 'ش', 'ك', 'م']);
  });
});

describe('Word export', () => {
  it('produces a docx with mirrored margins, RTL sections, guide words, footnotes and the reverse index', async () => {
    const job = {
      settings, fields: [], layout: defaultLayout('ar'), frontMatter: { ...defaultFrontMatter('معجم'), reverseIndexes: ['fr'] },
      entries: words, media: [], fonts: [], cover: defaultCover(),
      options: { format: 'docx' as const, chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true, cropMarks: false, bleed: 0 },
    };
    const files = unzipSync(await buildDocx(job, () => null));
    const doc = strFromU8(files['word/document.xml']);
    expect(strFromU8(files['word/settings.xml'])).toContain('<w:mirrorMargins/>');
    expect(doc).toContain('<w:bidi/></w:sectPr>');
    expect(doc).toContain('w:num="2"');
    for (const w of words) expect(doc).toContain(w.headword);
    expect(doc).toContain('bibliothèque');
    expect(doc).toContain('PAGEREF');
    const headers = Object.keys(files).filter((f) => /^word\/header\d*\.xml$/.test(f)).map((f) => strFromU8(files[f])).join('');
    expect(headers).toContain('STYLEREF');
    expect(strFromU8(files['word/footnotes.xml'])).toContain('جمعه كتب');
  });
});
