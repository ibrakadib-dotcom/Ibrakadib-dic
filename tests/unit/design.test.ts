/**
 * Phase 3 tests: font parsing & storage, ISBN barcode, cover geometry and
 * markup, interior/cover templates, text-style CSS and Word font embedding.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { unzipSync, strFromU8 } from 'fflate';
import { FontError, fontKind, missingChars, readFontInfo, woffToSfnt } from '@shared/fonts/sfnt';
import { availableFamilies, BUNDLED_FAMILIES, type FontFaceInfo } from '@shared/fonts/registry';
import { ean13Modules, ean13Svg, isbnToEan13 } from '@shared/layout/barcode';
import { COVER_DESIGNS, coverCss, coverGeometry, coverHtml, coverTextFor, defaultCover, mergeCover, spineWidth } from '@shared/layout/cover';
import { CHAPTER_STYLES, defaultFrontMatter, defaultLayout, TEXT_STYLE_KEYS } from '@shared/layout/settings';
import { printCss } from '@shared/layout/printCss';
import { INTERIOR_TEMPLATES, applyLayoutPatch, applyUserLayout, layoutToPatch } from '@shared/templates/interior';
import { COVER_TEMPLATES, applyCoverTemplate } from '@shared/templates/cover';
import { sampleEntries } from '@shared/templates/sample';
import { buildDocx, fontsToEmbed } from '../../src/main/export/docx';
import { defaultSettings } from '../../src/main/db/defaults';
import { Project } from '../../src/main/db/Project';

const fs = resolve(__dirname, '../../node_modules/@fontsource');
const file = (p: string) => new Uint8Array(readFileSync(join(fs, p)));
const inflate = (d: Uint8Array) => new Uint8Array(inflateSync(d));
const amiriWoff = file('amiri/files/amiri-arabic-400-normal.woff');
const amiriBoldWoff = file('amiri/files/amiri-arabic-700-normal.woff');
const serifWoff = file('noto-serif/files/noto-serif-latin-400-normal.woff');
const amiriWoff2 = file('amiri/files/amiri-arabic-400-normal.woff2');

describe('sfnt font parser', () => {
  it('recognises font containers', () => {
    expect(fontKind(amiriWoff)).toBe('woff');
    expect(fontKind(amiriWoff2)).toBe('woff2');
    expect(fontKind(woffToSfnt(amiriWoff, inflate))).toBe('ttf');
    expect(fontKind(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it('reads names, weight, embedding rights and script coverage', () => {
    const ar = readFontInfo(woffToSfnt(amiriWoff, inflate));
    expect(ar.family).toBe('Amiri');
    expect(ar.weight).toBe(400);
    expect(ar.italic).toBe(false);
    expect(ar.embeddable).toBe(true);
    expect(ar.scripts.arabic).toBe(true);
    expect(ar.glyphCount).toBeGreaterThan(100);
    expect(readFontInfo(woffToSfnt(amiriBoldWoff, inflate)).weight).toBe(700);
    const la = readFontInfo(woffToSfnt(serifWoff, inflate));
    expect(la.family).toBe('Noto Serif');
    expect(la.scripts).toEqual({ arabic: false, latin: true, african: false, ajami: false }); // the basic Latin subset only
  });

  it('lists characters missing from a font', () => {
    const sfnt = woffToSfnt(serifWoff, inflate);
    expect(missingChars(sfnt, 'Façade 123')).toEqual([]);
    expect(missingChars(sfnt, 'abc كتب')).toEqual(['ك', 'ت', 'ب']);
  });

  it('refuses WOFF2 and garbage with a typed error', () => {
    expect(() => readFontInfo(amiriWoff2)).toThrow(FontError);
    try { readFontInfo(amiriWoff2); } catch (e) { expect((e as FontError).code).toBe('woff2'); }
    try { readFontInfo(new Uint8Array(64)); } catch (e) { expect((e as FontError).code).toBe('invalid'); }
  });

  it('groups imported faces with bundled families', () => {
    const face = (family: string, weight = 400): FontFaceInfo => ({
      id: family + weight, family, subfamily: 'Regular', weight, style: 'normal', format: 'ttf', embeddable: true,
      license: '', copyright: '', scripts: { arabic: false, latin: true }, size: 1,
    });
    const fams = availableFamilies([face('My Font'), face('My Font', 700), face('amiri')]);
    expect(fams.length).toBe(BUNDLED_FAMILIES.length + 1);
    expect(fams.find((f) => f.family === 'My Font')?.faces.length).toBe(2);
    expect(fams.find((f) => f.family === 'Amiri')?.faces.length).toBe(1);
  });
});

describe('fonts stored in the project file', () => {
  let dir: string;
  let p: Project;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lexf-')); p = Project.create(join(dir, 't.lexproj'), { title: 'T' }); });
  afterEach(() => { p.close(); rmSync(dir, { recursive: true, force: true }); });

  it('imports WOFF as sfnt, dedupes, survives reopen and deletes', () => {
    const a = p.addFont(amiriWoff);
    const b = p.addFont(amiriWoff);
    expect(b.id).toBe(a.id);
    p.addFont(amiriBoldWoff);
    expect(fontKind(p.fontData(a.id)!.data)).toBe('ttf');
    const path = p.path;
    p.close();
    p = Project.open(path);
    expect(p.listFonts().map((f) => f.weight).sort()).toEqual([400, 700]);
    expect(p.fontMissing(a.id, 'كتب')).toEqual([]);
    p.deleteFont(a.id);
    expect(p.listFonts().length).toBe(1);
    expect(() => p.addFont(amiriWoff2)).toThrow(FontError);
  });

  it('stores the cover and user templates', () => {
    expect(p.cover).toEqual(defaultCover());
    p.saveCover({ ...p.cover, title: 'غلاف', colors: { ...p.cover.colors, bg: '#000000' } });
    expect(p.cover.title).toBe('غلاف');
    const t = p.saveTemplate({ kind: 'interior', name: 'قالبي', data: layoutToPatch(defaultLayout('ar')) });
    expect(p.listTemplates('interior').map((x) => x.name)).toEqual(['قالبي']);
    expect(p.listTemplates('cover')).toEqual([]);
    p.deleteTemplate(t.id);
    expect(p.listTemplates('interior')).toEqual([]);
  });
});

describe('ISBN barcode (EAN-13)', () => {
  it('converts ISBN-10 and ISBN-13', () => {
    expect(isbnToEan13('0-306-40615-2')).toBe('9780306406157');
    expect(isbnToEan13('978-0-306-40615-7')).toBe('9780306406157');
    expect(isbnToEan13('978-0-306-40615-6')).toBeNull();
  });

  it('encodes the standard module pattern', () => {
    const bits = ean13Modules('9780306406157');
    expect(bits).toHaveLength(95);
    expect(bits.startsWith('101')).toBe(true);
    expect(bits.slice(45, 50)).toBe('01010');
    expect(bits.endsWith('101')).toBe(true);
    // first digit 9 → parity LGGLGL; digit 7 encoded with L = 0111011
    expect(bits.slice(3, 10)).toBe('0111011');
    // right half starts with digit 4 → R = 1011100
    expect(bits.slice(50, 57)).toBe('1011100');
    expect(ean13Svg('9780306406157')).toContain('<svg');
    expect(() => ean13Modules('123')).toThrow();
  });
});

describe('cover', () => {
  const page = { width: 170, height: 240 };

  it('computes the spine from the page count and the sheet size', () => {
    expect(spineWidth(400, 0.1)).toBe(20.5);
    expect(spineWidth(401, 0.1)).toBe(20.6);
    expect(spineWidth(4, 0.1)).toBe(1);
    const g = coverGeometry(page, { ...defaultCover(), bleed: 3, cropMarks: true }, 400);
    expect(g.sheetW).toBeCloseTo(2 * 170 + 20.5 + 2 * 13);
    expect(g.sheetH).toBe(240 + 26);
    const g2 = coverGeometry(page, { ...defaultCover(), bleed: 0, cropMarks: false }, 400);
    expect(g2.sheetW).toBeCloseTo(360.5);
  });

  it('lays out the panels by reading direction and fills texts from the title page', () => {
    const fm = { ...defaultFrontMatter('معجم الألفاظ'), authors: 'فلان', isbn: '978-0-306-40615-7' };
    const c = mergeCover({ title: '', backText: 'نبذة' });
    const settings = defaultSettings({ title: 'x', author: '' });
    const g = coverGeometry(page, c, 300);
    const rtl = coverTextFor(c, fm, settings, 'ar', 'rtl');
    expect(rtl.title).toBe('معجم الألفاظ');
    const html = coverHtml(c, g, rtl, (id) => `lexmedia://media/${id}`);
    expect(html).toContain('معجم الألفاظ');
    expect(html).toContain('نبذة');
    expect(html).toContain('<svg');
    const x = (h: string, panel: string) => Number(h.match(new RegExp(`cv-${panel}" style="left:([\\d.]+)mm`))![1]);
    const order = (h: string) => [x(h, 'front'), x(h, 'back')];
    const [fr, bk] = order(html);
    expect(fr).toBeLessThan(bk); // RTL: front panel on the left
    const ltr = coverHtml(c, g, coverTextFor(c, fm, settings, 'fr', 'ltr'), () => '');
    const [fr2, bk2] = order(ltr);
    expect(bk2).toBeLessThan(fr2);
    expect(coverCss(c, g)).toContain(`${g.sheetW}mm`);
  });

  it('has at least 10 templates covering every design', () => {
    expect(COVER_TEMPLATES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(COVER_TEMPLATES.map((t) => t.id)).size).toBe(COVER_TEMPLATES.length);
    for (const t of COVER_TEMPLATES) expect(COVER_DESIGNS).toContain(t.design);
    const c = applyCoverTemplate({ ...defaultCover(), title: 'كتابي', imageId: 'img' }, COVER_TEMPLATES[3]);
    expect(c.template).toBe(COVER_TEMPLATES[3].id);
    expect(c.title).toBe('كتابي');
    expect(c.imageId).toBe('img');
    const g = coverGeometry(page, c, 100);
    const text = { title: 't', subtitle: '', authors: '', publisher: '', backText: '', isbn: '', lang: 'ar', dir: 'rtl' as const };
    for (const t of COVER_TEMPLATES) expect(coverHtml(applyCoverTemplate(c, t), g, text, () => '')).toContain('cv-front');
  });
});

describe('interior templates', () => {
  const base = defaultLayout('ar');

  it('provides at least 10 distinct templates', () => {
    expect(INTERIOR_TEMPLATES.length).toBeGreaterThanOrEqual(10);
    const ids = INTERIOR_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const looks = INTERIOR_TEMPLATES.map((t) => JSON.stringify(layoutToPatch(applyLayoutPatch(base, t.patch))));
    expect(new Set(looks).size).toBe(looks.length);
    for (const t of INTERIOR_TEMPLATES) for (const l of ['ar', 'fr', 'en'] as const) expect(t.name[l]).toBeTruthy();
  });

  it('keeps numbering and PDF options, and optionally the page', () => {
    const custom = { ...base, numbering: { ...base.numbering, startAt: 9 }, page: { preset: 'custom' as const, width: 150, height: 220 } };
    const pocket = INTERIOR_TEMPLATES.find((t) => t.id === 'pocket')!;
    const a = applyLayoutPatch(custom, pocket.patch);
    expect(a.page.preset).toBe('A6');
    expect(a.numbering.startAt).toBe(9);
    const b = applyLayoutPatch(custom, pocket.patch, true);
    expect(b.page).toEqual(custom.page);
    expect(b.margins).toEqual(custom.margins);
    expect(b.fontSize).toBe(a.fontSize);
  });

  it('round-trips a user template, including a custom page', () => {
    const mine = { ...applyLayoutPatch(base, INTERIOR_TEMPLATES[2].patch), page: { preset: 'custom' as const, width: 150, height: 220 },
      styles: { headword: { color: '#123456' } } };
    const back = applyUserLayout(base, JSON.parse(JSON.stringify(layoutToPatch(mine))));
    expect(layoutToPatch(back)).toEqual(layoutToPatch(mine));
    expect(back.numbering).toEqual(base.numbering);
  });

  it('renders sample entries for the gallery', () => {
    const s = sampleEntries(['fr', 'en']);
    expect(s.length).toBeGreaterThanOrEqual(10);
    expect(s.every((e) => e.senses[0].translations.some((t) => t.lang === 'fr'))).toBe(true);
  });
});

describe('text styles', () => {
  it('turns style overrides and chapter styles into print CSS', () => {
    const l = { ...defaultLayout('ar'), accent: '#7a1f1f', chapterStyle: 'inverse' as const,
      styles: { headword: { font: 'My Font', scale: 1.2, bold: false, color: '#ff0000' }, folio: { italic: true } } };
    const css = printCss(l);
    expect(css).toMatch(/\.lx-book \.lx-hw[^{]*\{[^}]*font-family: 'My Font'/);
    expect(css).toMatch(/\.lx-hw[^{]*\{[^}]*font-size: 1\.2em/);
    expect(css).toMatch(/\.lx-hw[^{]*\{[^}]*font-weight: 400/);
    expect(css).toMatch(/\.lx-folio[^{]*\{[^}]*font-style: italic/);
    expect(css).toContain('background: #7a1f1f');
    expect(TEXT_STYLE_KEYS.length).toBe(14);
    for (const s of CHAPTER_STYLES) expect(printCss({ ...l, chapterStyle: s })).toContain('.lx-chapter');
  });
});

describe('Word export with fonts and styles', () => {
  const sfnt = woffToSfnt(serifWoff, inflate);
  const face: FontFaceInfo = {
    id: 'f1', family: 'Test Serif', subfamily: 'Regular', weight: 400, style: 'normal', format: 'ttf', embeddable: true,
    license: '', copyright: '', scripts: { arabic: false, latin: true }, size: sfnt.length,
  };

  it('picks embeddable faces of the families in use', () => {
    expect(fontsToEmbed(['Test Serif'], [face], () => sfnt)).toHaveLength(1);
    expect(fontsToEmbed(['Test Serif'], [{ ...face, embeddable: false }], () => sfnt)).toHaveLength(0);
    expect(fontsToEmbed(['Amiri'], [face], () => sfnt)).toHaveLength(0);
  });

  it('embeds the font and applies colours and chapter decoration', async () => {
    const layout = { ...defaultLayout('ar'), fonts: { ...defaultLayout('ar').fonts, latin: 'Test Serif' }, accent: '#7a1f1f',
      chapterStyle: 'ornament' as const, styles: { headword: { color: '#00aa00' } } };
    const settings = defaultSettings({ title: 'معجم', author: '' });
    const job = {
      settings, fields: [], layout, frontMatter: defaultFrontMatter('معجم'), entries: sampleEntries(['fr', 'en']), media: [],
      fonts: [face], cover: defaultCover(),
      options: { format: 'docx' as const, chapters: [], approvedOnly: false, includeFrontMatter: false, includeIndexes: false, cropMarks: false, bleed: 0 },
    };
    const files = unzipSync(await buildDocx(job, () => null, () => sfnt));
    expect(Object.keys(files).some((k) => /^word\/fonts\/.+\.odttf$/.test(k))).toBe(true);
    expect(strFromU8(files['word/fontTable.xml'])).toContain('Test Serif');
    expect(strFromU8(files['word/styles.xml']).toUpperCase()).toContain('00AA00');
    expect(strFromU8(files['word/document.xml'])).toContain('۞');
  });
});
