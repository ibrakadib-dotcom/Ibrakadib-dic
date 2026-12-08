/**
 * Word (.docx) export.
 *
 * Produces an editable document that mirrors the PDF layout:
 *  - page size, margins (mirrored for facing pages), columns with rule;
 *  - one section per chapter so headings span the columns (newPage mode);
 *  - guide words in the header via STYLEREF fields on the "Headword"
 *    character style (first and last headword on each page — the classic
 *    Word dictionary technique);
 *  - footnotes restarting on each page, page numbers in Arabic-Indic, Abjad
 *    or Roman numerals, images with captions;
 *  - bookmarks on every headword, so the table of contents and the reverse
 *    index use PAGEREF fields that Word updates on opening.
 * Entry text comes from the same runs as the PDF (shared/layout/entryHtml.ts).
 */
import {
  AlignmentType, Bookmark, BorderStyle, Document, Footer, FootnoteReferenceRun, Header, ImageRun, LeaderType, NoteNumberRestart,
  NumberFormat, Packer, PageNumber, ShadingType, PageReference, Paragraph, SectionType, SimpleField, Table, TableCell, TableRow,
  TabStopType, TextRun, VerticalAlignSection, WidthType, type ISectionOptions, type ParagraphChild,
} from 'docx';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import type { PrintJob } from '@shared/layout/job';
import type { EntryDoc, MediaInfo } from '@shared/types';
import { sourceLanguage, targetLanguages } from '@shared/types';
import { entryRuns, makeRenderContext, type Run } from '@shared/layout/entryHtml';
import { buildReverseIndex } from '@shared/layout/reverseIndex';
import { isRtlLanguage, scriptOf } from '@shared/lang/sortKey';
import { hasAdlam } from '@shared/lang/adlam';
import { ffScript } from '@shared/lang/fulfulde';
import { formatNumber, type NumeralStyle } from '@shared/lang/numerals';
import { CONTENT_STRINGS, fill, metaLangFor } from '@shared/i18n/content';
import type { TextStyle, TextStyleKey } from '@shared/layout/settings';
import { ajamiFamily, type FontFaceInfo } from '@shared/fonts/registry';

/** Font of Adlam runs in Word files (bundled fonts are not embedded in .docx). */
export const WORD_ADLAM_FONT = 'Ebrima';

/** Run classes affected by each text style. */
const STYLE_RUNS: Partial<Record<TextStyleKey, Run['cls'][]>> = {
  headword: ['hw'], grammar: ['gram', 'label'], root: ['root'], senseNo: ['sn'], definition: ['def'], translation: ['tr'],
  example: ['exs'], exampleTranslation: ['ext'], relation: ['relw'],
};

const hex = (c?: string) => (c ? c.replace('#', '').toUpperCase() : undefined);

/**
 * Faces to embed in the .docx for the families the book uses: regular,
 * bold, italic and bold italic of each imported family whose licence
 * allows embedding (bundled families are not embedded: they are free to install).
 */
export function fontsToEmbed(families: string[], faces: FontFaceInfo[], load: (id: string) => Uint8Array | null) {
  const out: { name: string; data: Buffer; bold?: Buffer; italic?: Buffer; boldItalic?: Buffer }[] = [];
  for (const family of new Set(families.filter(Boolean))) {
    const fam = faces.filter((f) => f.family.toLowerCase() === family.toLowerCase() && f.embeddable);
    if (!fam.length) continue;
    const pick = (bold: boolean, italic: boolean) => {
      const c = fam.filter((f) => (f.style === 'italic') === italic && (f.weight >= 600) === bold);
      c.sort((a, b) => Math.abs(a.weight - (bold ? 700 : 400)) - Math.abs(b.weight - (bold ? 700 : 400)));
      const d = c[0] ? load(c[0].id) : null;
      return d ? Buffer.from(d) : undefined;
    };
    const regular = pick(false, false) ?? pick(true, false) ?? pick(false, true);
    if (!regular) continue;
    out.push({ name: fam[0].family, data: regular, bold: pick(true, false), italic: pick(false, true), boldItalic: pick(true, true) });
  }
  return out;
}

const MM = 56.6929; // twips per mm
const tw = (mm: number) => Math.round(mm * MM);
const PX_PER_MM = 96 / 25.4;

const WORD_NUMBERS: Record<NumeralStyle, (typeof NumberFormat)[keyof typeof NumberFormat]> = {
  western: NumberFormat.DECIMAL,
  'arabic-indic': NumberFormat.HINDI_NUMBERS,
  adlam: NumberFormat.DECIMAL, // Word has no Adlam page-number format
  roman: NumberFormat.LOWER_ROMAN,
  'roman-upper': NumberFormat.UPPER_ROMAN,
  abjad: NumberFormat.ARABIC_ABJAD,
};

/** Bookmark name for an entry (letters/digits/underscore, ≤ 40 chars). */
const bm = (id: string) => `e_${id.replace(/[^A-Za-z0-9]/g, '').slice(0, 36)}`;

export interface DocxMedia { info: MediaInfo; data: Uint8Array }

export async function buildDocx(
  job: PrintJob,
  loadMedia: (id: string) => DocxMedia | null,
  loadFont: (id: string) => Uint8Array | null = () => null,
): Promise<Uint8Array> {
  const { settings, layout: L, frontMatter: fm, options } = job;
  const src = sourceLanguage(settings);
  const targets = targetLanguages(settings);
  const rtl = isRtlLanguage(src);
  const S = CONTENT_STRINGS[metaLangFor(src)];
  const ctx = makeRenderContext({ sourceLang: src, targetLangs: targets, fields: job.fields, showRoot: settings.showRoot, numerals: L.numbering.body });
  const fontAr = L.fonts.arabic;
  const fontLa = L.fonts.latin;
  const size = Math.round(L.fontSize * 2); // half-points
  const font = { ascii: fontLa, hAnsi: fontLa, cs: fontAr, eastAsia: fontLa };
  // Adlam text: one font on every slot. Ebrima ships with Windows and has Adlam; Word substitutes another one elsewhere.
  const adlamFont = { ascii: WORD_ADLAM_FONT, hAnsi: WORD_ADLAM_FONT, cs: WORD_ADLAM_FONT, eastAsia: WORD_ADLAM_FONT };
  // Fula Ajami: an Arabic font that has the Adamawa letters (see ajamiFamily).
  const ajamiFont = { ...font, cs: ajamiFamily(fontAr) };
  const runFont = (t: string, lang: string | undefined) => ((lang ? scriptOf(lang) === 'Adlm' : false) || hasAdlam(t) ? adlamFont
    : lang && ffScript(lang) === 'Arab' ? ajamiFont : font);
  const srcAdlam = scriptOf(src) === 'Adlm';

  // ── footnotes collected while writing entries ──
  const footnotes: Record<number, { children: Paragraph[] }> = {};
  let noteNo = 0;

  const textRun = (t: string, lang: string | undefined, extra: Record<string, unknown> = {}) => {
    const r = lang ? isRtlLanguage(lang) : rtl;
    return new TextRun({ text: t, rightToLeft: r, font: runFont(t, lang), size, sizeComplexScript: size, ...extra });
  };

  /** Run properties of a text style override (relative to `base` half-points). */
  const styleProps = (s: TextStyle | undefined, base = size): Record<string, unknown> => {
    if (!s) return {};
    const p: Record<string, unknown> = {};
    if (s.font) p.font = { ascii: s.font, hAnsi: s.font, cs: s.font, eastAsia: s.font };
    if (s.scale && s.scale !== 1) { p.size = Math.round(base * s.scale); p.sizeComplexScript = p.size; }
    if (s.bold !== undefined) { p.bold = s.bold; p.boldComplexScript = s.bold; }
    if (s.italic !== undefined) { p.italics = s.italic; p.italicsComplexScript = s.italic; }
    if (s.color) p.color = hex(s.color);
    return p;
  };
  const runStyle = new Map<string, TextStyle>();
  for (const [k, classes] of Object.entries(STYLE_RUNS) as [TextStyleKey, Run['cls'][]][]) {
    const st = L.styles[k];
    if (st) for (const c of classes) runStyle.set(c, st);
  }
  const accent = hex(L.accent) ?? '222222';

  function runToChildren(r: Run, e: EntryDoc): ParagraphChild[] {
    const latin = !r.lang || !isRtlLanguage(r.lang);
    const st = runStyle.get(r.cls);
    if (st && r.cls !== 'hw') {
      const base = r.cls === 'gram' || r.cls === 'label' ? (latin ? { italics: true } : { color: '444444' }) : r.cls === 'sn' || r.cls === 'relw' ? { bold: true, boldComplexScript: true } : r.cls === 'ext' ? { italics: true } : {};
      return [textRun(r.t, r.lang, { ...base, ...styleProps(st) })];
    }
    switch (r.cls) {
      case 'hw':
        return [new Bookmark({ id: bm(e.id), children: [new TextRun({ text: r.t, style: 'Headword', rightToLeft: rtl, ...(srcAdlam || hasAdlam(r.t) ? { font: adlamFont } : ffScript(src) === 'Arab' ? { font: ajamiFont } : {}) })] })];
      case 'hom': return [textRun(r.t, r.lang, { superScript: true })];
      case 'gram': case 'label': case 'reltype':
        return [textRun(r.t, r.lang, latin ? { italics: true } : { color: '444444' })];
      case 'root': return [textRun(r.t, 'ar', { color: '444444' })];
      case 'sn': case 'relw': return [textRun(r.t, r.lang, { bold: true, boldComplexScript: true })];
      case 'exmark': return [textRun(r.t, undefined, { size: Math.round(size * 0.75) })];
      case 'ext': return [textRun(r.t, r.lang, { italics: true })];
      case 'langsep': return [textRun(r.t, undefined, { color: '777777' })];
      case 'ipa': return [textRun(r.t, 'en')];
      case 'fnref': {
        const note = e.footnotes.find((f) => f.id === r.fn);
        if (!note?.text.trim()) return [];
        noteNo++;
        footnotes[noteNo] = {
          children: [new Paragraph({ bidirectional: rtl, children: [textRun(`${e.headword}: `, src, { bold: true, boldComplexScript: true }), textRun(note.text, src)] })],
        };
        return [new FootnoteReferenceRun(noteNo)];
      }
      default: return [textRun(r.t, r.lang)];
    }
  }

  const entryParagraph = (e: EntryDoc) =>
    new Paragraph({ style: 'Entry', bidirectional: rtl, children: entryRuns(e, ctx).flatMap((r) => runToChildren(r, e)) });

  const colWidthMm = (cols: number) => (L.page.width - L.margins.inner - L.margins.outer - (cols - 1) * L.columnGap) / cols;

  function imageParagraphs(e: EntryDoc): Paragraph[] {
    const out: Paragraph[] = [];
    for (const img of e.images) {
      const m = loadMedia(img.mediaId);
      if (!m) continue;
      const wMm = colWidthMm(L.columns) * Math.min(100, Math.max(10, img.sizePct)) / 100;
      const w = Math.round(wMm * PX_PER_MM);
      const h = Math.round(w * (m.info.height / Math.max(1, m.info.width)));
      const type = m.info.mime.includes('png') ? 'png' : m.info.mime.includes('gif') ? 'gif' : 'jpg';
      const alignment = img.align === 'center' ? AlignmentType.CENTER : img.align === 'start' ? AlignmentType.START : AlignmentType.END;
      out.push(new Paragraph({ alignment, bidirectional: rtl, keepNext: Boolean(img.caption), children: [new ImageRun({ type, data: m.data, transformation: { width: w, height: h } })] }));
      if (img.caption.trim()) out.push(new Paragraph({ style: 'Caption', bidirectional: rtl, children: [textRun(img.caption, src, { italics: true })] }));
    }
    return out;
  }

  // ── page setup shared by all sections ──
  const pageSetup = (numerals?: NumeralStyle, start?: number) => ({
    size: { width: tw(L.page.width), height: tw(L.page.height) },
    margin: {
      top: tw(L.margins.top + 8), bottom: tw(L.margins.bottom + 6),
      // With mirrored margins Word treats "left" as inside and "right" as outside.
      left: tw(L.margins.inner), right: tw(L.margins.outer),
      header: tw(L.margins.top), footer: tw(L.margins.bottom),
    },
    ...(numerals ? { pageNumbers: { start, formatType: WORD_NUMBERS[numerals] } } : {}),
  });

  const emptyHeader = { default: new Header({ children: [new Paragraph({})] }) };
  const emptyFooter = { default: new Footer({ children: [new Paragraph({})] }) };
  const folioFooter = new Footer({
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font, size, sizeComplexScript: size })] })],
  });
  const textWidth = tw(L.page.width - L.margins.inner - L.margins.outer);
  const guideHeader = (style: string) => new Header({
    children: [new Paragraph({
      bidirectional: rtl,
      tabStops: [{ type: TabStopType.CENTER, position: Math.round(textWidth / 2) }, { type: TabStopType.END, position: textWidth }],
      ...(L.headRule ? { border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 2 } } } : {}),
      children: [
        new SimpleField(`STYLEREF "${style}"`, ''),
        new TextRun({ text: '\t\t' }),
        new SimpleField(`STYLEREF "${style}" \\l`, ''),
      ].map((c) => c),
    })],
  });
  const titleHeader = (title: string) => ({
    default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, bidirectional: rtl, children: [textRun(title, src, { italics: true })] })] }),
  });

  const sections: ISectionOptions[] = [];
  const front = L.numbering.front;
  let frontStarted = false;
  const frontSection = (children: Paragraph[] | (Paragraph | Table)[], extra: Partial<ISectionOptions['properties']> = {}, headers = emptyHeader, footers: { default: Footer } = { default: folioFooter }) => {
    sections.push({
      properties: { page: pageSetup(frontStarted ? undefined : front, frontStarted ? undefined : 1), ...extra },
      headers, footers, children,
    });
    frontStarted = true;
  };
  const p = (text: string, opts: Record<string, unknown> = {}, run: Record<string, unknown> = {}) =>
    new Paragraph({ bidirectional: rtl, ...opts, children: [textRun(text, src, run)] });
  const paras = (text: string) => text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
    .map((x) => new Paragraph({ style: 'BodyText', bidirectional: rtl, children: [textRun(x.replace(/\n/g, ' '), src)] }));

  const title = fm.title || settings.title;
  const chapters: string[] = [];
  for (const e of job.entries) if (e.chapter !== undefined && chapters.at(-1) !== e.chapter) chapters.push(e.chapter ?? '');
  const indexLangs = options.includeIndexes ? fm.reverseIndexes.filter((l) => targets.includes(l)) : [];

  // ── front matter ──
  if (options.includeFrontMatter) {
    if (fm.titlePage) {
      frontSection([
        p(title, { alignment: AlignmentType.CENTER, spacing: { after: 400 } }, { bold: true, boldComplexScript: true, size: size * 3, sizeComplexScript: size * 3 }),
        ...(fm.subtitle ? [p(fm.subtitle, { alignment: AlignmentType.CENTER, spacing: { after: 600 } }, { size: Math.round(size * 1.5), sizeComplexScript: Math.round(size * 1.5) })] : []),
        ...(fm.authors ? [p(fm.authors, { alignment: AlignmentType.CENTER, spacing: { after: 1200 } }, { size: Math.round(size * 1.4), sizeComplexScript: Math.round(size * 1.4) })] : []),
        p([fm.publisher, fm.place, fm.year].filter(Boolean).join(' — '), { alignment: AlignmentType.CENTER }),
      ], { verticalAlign: VerticalAlignSection.CENTER }, emptyHeader, emptyFooter);
    }
    if (fm.copyrightPage) {
      const rows = [[S.print.edition, fm.edition], [S.print.publisher, fm.publisher], [S.print.place, fm.place], [S.print.year, fm.year], [S.print.isbn, fm.isbn]]
        .filter(([, v]) => v).map(([k, v]) => p(`${k}: ${v}`));
      frontSection([
        p(`${title}${fm.authors ? ` — ${fm.authors}` : ''}`, {}, { bold: true, boldComplexScript: true }),
        ...rows,
        p(fm.copyright || `© ${fm.year} ${fm.publisher || fm.authors}`, { spacing: { before: 200 } }),
        p(S.print.rights),
      ], { verticalAlign: VerticalAlignSection.BOTTOM, type: SectionType.NEXT_PAGE }, emptyHeader, emptyFooter);
    }
    if (fm.toc) {
      const line = (label: string, bookmark: string, sub = false) => new Paragraph({
        bidirectional: rtl,
        indent: sub ? { start: tw(6) } : undefined,
        spacing: { before: sub ? 0 : 120 },
        tabStops: [{ type: TabStopType.END, position: textWidth, leader: LeaderType.DOT }],
        children: [textRun(label, src, sub ? {} : { bold: true, boldComplexScript: true }), new TextRun({ text: '\t' }), new PageReference(bookmark)],
      });
      const lines: Paragraph[] = [p(S.print.toc, { style: 'Heading' })];
      if (fm.introduction && fm.introductionText.trim()) lines.push(line(S.print.introduction, 'sec_intro'));
      if (fm.guide && fm.guideText.trim()) lines.push(line(S.print.guide, 'sec_guide'));
      if (fm.symbols) lines.push(line(S.print.symbols, 'sec_symbols'));
      lines.push(line(S.print.dictionary, 'ch_0'));
      chapters.forEach((c, i) => lines.push(line(fill(S.print.chapter, { c }), `ch_${i}`, true)));
      for (const l of indexLangs) lines.push(line(fill(S.print.reverseIndex, { lang: S.languages[l] ?? l }), `sec_index_${l}`));
      frontSection(lines, { type: SectionType.ODD_PAGE }, titleHeader(S.print.toc));
    }
    const headed = (text: string, key: string) =>
      new Paragraph({ style: 'Heading', bidirectional: rtl, children: [new Bookmark({ id: `sec_${key}`, children: [textRun(text, src)] })] });
    if (fm.introduction && fm.introductionText.trim()) {
      frontSection([headed(S.print.introduction, 'intro'), ...paras(fm.introductionText)], { type: SectionType.ODD_PAGE }, titleHeader(S.print.introduction));
    }
    if (fm.guide && fm.guideText.trim()) {
      frontSection([headed(S.print.guide, 'guide'), ...paras(fm.guideText)], { type: SectionType.ODD_PAGE }, titleHeader(S.print.guide));
    }
    if (fm.symbols) {
      const n = (k: number) => formatNumber(k, ctx.numerals);
      const rows: [string, string][] = [['◆', S.print.sym.example], [rtl ? '←' : '→', S.print.sym.reference], ['[ ]', S.print.sym.root],
        [S.print.sym.pluralAbbr, S.print.sym.plural], ['/ /', S.print.sym.ipa], [`${n(1)}.`, S.print.sym.sense], ['²', S.print.sym.homonym]];
      const table = new Table({
        visuallyRightToLeft: rtl,
        width: { size: 70, type: WidthType.PERCENTAGE },
        alignment: AlignmentType.CENTER,
        rows: rows.map(([a, b]) => new TableRow({
          children: [
            new TableCell({ width: { size: 20, type: WidthType.PERCENTAGE }, children: [p(a, { alignment: AlignmentType.CENTER }, { bold: true, boldComplexScript: true })] }),
            new TableCell({ children: [p(b)] }),
          ],
        })),
      });
      frontSection([headed(S.print.symbols, 'symbols'), table], { type: SectionType.ODD_PAGE }, titleHeader(S.print.symbols));
    }
  }

  // ── dictionary body ──
  const bodyCols = { count: L.columns, space: tw(L.columnGap), separate: L.columnRule && L.columns > 1, equalWidth: true };
  const noteProps = { restart: L.footnotes === 'page' ? NoteNumberRestart.EACH_PAGE : NoteNumberRestart.CONTINUOUS };
  let firstBody = true;
  const bodyProps = (type: (typeof SectionType)[keyof typeof SectionType], cols: typeof bodyCols | { count: 1 }) => {
    const props = {
      type,
      column: cols,
      footnoteProperties: noteProps,
      page: firstBody ? pageSetup(L.numbering.body, L.numbering.startAt) : pageSetup(),
    };
    return props;
  };
  function chapterDecor(): Record<string, unknown> {
    const line = (style: (typeof BorderStyle)[keyof typeof BorderStyle], sz: number) => ({ style, size: sz, color: accent, space: 2 });
    switch (L.chapterStyle) {
      case 'plain': case 'ornament': return {};
      case 'boxed': { const b = line(BorderStyle.SINGLE, 8); return { border: { top: b, bottom: b, left: b, right: b }, indent: { start: tw(25), end: tw(25) } }; }
      case 'inverse': return { shading: { type: ShadingType.CLEAR, fill: accent, color: 'auto' } };
      case 'double': { const b = line(BorderStyle.DOUBLE, 12); return { border: { top: b, bottom: b } }; }
      default: return { border: { bottom: line(BorderStyle.SINGLE, 8) } };
    }
  }
  const chapterLabel = (c: string) => (L.chapterStyle === 'ornament' ? `۞ ${c} ۞` : c);
  const headingFor = (c: string, i: number) => new Paragraph({
    style: 'Chapter',
    bidirectional: rtl,
    children: [new Bookmark({ id: `ch_${i}`, children: [textRun(chapterLabel(c), src)] })],
  });

  const byChapter = chapters.map((c) => ({ c, entries: [] as EntryDoc[] }));
  let ci = -1;
  for (const e of job.entries) {
    if (ci < 0 || byChapter[ci].c !== e.chapter) ci = byChapter.findIndex((x, k) => k > ci && x.c === e.chapter);
    if (ci >= 0) byChapter[ci].entries.push(e);
  }

  if (L.chapterMode === 'newPage') {
    byChapter.forEach(({ c, entries }, i) => {
      const startType = firstBody ? (L.bodyOnRecto ? SectionType.ODD_PAGE : SectionType.NEXT_PAGE) : SectionType.NEXT_PAGE;
      const headerDef = firstBody ? { headers: { default: guideHeader('Headword') }, footers: { default: folioFooter } } : {};
      sections.push({ properties: bodyProps(startType, { count: 1 }), ...headerDef, children: [headingFor(c, i)] });
      firstBody = false;
      sections.push({
        properties: bodyProps(SectionType.CONTINUOUS, bodyCols),
        children: entries.flatMap((e) => [entryParagraph(e), ...imageParagraphs(e)]),
      });
    });
  } else {
    const children: Paragraph[] = [];
    byChapter.forEach(({ c, entries }, i) => {
      children.push(headingFor(c, i));
      for (const e of entries) children.push(entryParagraph(e), ...imageParagraphs(e));
    });
    sections.push({
      properties: bodyProps(L.bodyOnRecto ? SectionType.ODD_PAGE : SectionType.NEXT_PAGE, bodyCols),
      headers: { default: guideHeader('Headword') }, footers: { default: folioFooter }, children,
    });
    firstBody = false;
  }

  // ── reverse indexes ──
  for (const lang of indexLangs) {
    const items = buildReverseIndex(job.entries, lang);
    if (!items.length) continue;
    const ixRtl = isRtlLanguage(lang);
    const titleText = fill(S.print.reverseIndex, { lang: S.languages[lang] ?? lang });
    const children: Paragraph[] = [new Paragraph({ style: 'Heading', bidirectional: rtl, children: [new Bookmark({ id: `sec_index_${lang}`, children: [textRun(titleText, src)] })] })];
    let last = '';
    for (const it of items) {
      if (it.chapter !== last) { children.push(new Paragraph({ style: 'Chapter', keepNext: true, bidirectional: ixRtl, children: [textRun(it.chapter, lang)] })); last = it.chapter; }
      const refs: ParagraphChild[] = [];
      it.refs.forEach((r, k) => {
        if (k) refs.push(textRun(rtl ? '، ' : ', ', src));
        refs.push(textRun(r.headword, src), new TextRun({ text: ' ' }), new PageReference(bm(r.entryId)));
      });
      children.push(new Paragraph({
        style: 'IndexEntry', bidirectional: ixRtl,
        children: [new TextRun({ text: it.text, style: 'IndexWord', rightToLeft: ixRtl }), new TextRun({ text: ' ' }), ...refs],
      }));
    }
    sections.push({
      properties: { type: SectionType.ODD_PAGE, column: { ...bodyCols, count: fm.reverseIndexColumns }, page: pageSetup() },
      headers: { default: guideHeader('IndexWord') }, footers: { default: folioFooter }, children,
    });
  }

  const doc = new Document({
    fonts: fontsToEmbed([L.fonts.arabic, L.fonts.latin, ...Object.values(L.styles).map((s) => s?.font ?? '')], job.fonts, loadFont),
    creator: fm.authors || settings.author || 'Lexicon Studio',
    title,
    description: 'Lexicon Studio',
    features: { updateFields: true },
    footnotes,
    styles: {
      default: { document: { run: { font, size, sizeComplexScript: size } } },
      paragraphStyles: [
        {
          id: 'Entry', name: 'Entry', basedOn: 'Normal', quickFormat: true,
          run: { font, size, sizeComplexScript: size },
          paragraph: {
            alignment: L.justify ? AlignmentType.JUSTIFIED : AlignmentType.START,
            spacing: { after: Math.round(L.entrySpacing * 20), line: Math.round(L.lineHeight * 240) },
            indent: { start: tw(L.hangingIndent), hanging: tw(L.hangingIndent) },
          },
        },
        {
          id: 'Chapter', name: 'Chapter', basedOn: 'Normal', next: 'Entry',
          run: { font, bold: true, boldComplexScript: true, size: size * 3, sizeComplexScript: size * 3, ...(L.chapterStyle === 'inverse' ? { color: 'FFFFFF' } : {}), ...styleProps(L.styles.chapter, size * 3) },
          paragraph: { alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 200 }, ...chapterDecor() },
        },
        {
          id: 'Heading', name: 'Lexicon Heading', basedOn: 'Normal',
          run: { font, bold: true, boldComplexScript: true, size: size * 2, sizeComplexScript: size * 2 },
          paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 300 } },
        },
        {
          id: 'BodyText', name: 'Lexicon Body', basedOn: 'Normal',
          paragraph: { alignment: AlignmentType.JUSTIFIED, spacing: { after: 120, line: Math.round(L.lineHeight * 240) } },
        },
        {
          id: 'IndexEntry', name: 'Index Entry', basedOn: 'Normal',
          run: { font, size: Math.round(size * 0.92), sizeComplexScript: Math.round(size * 0.92) },
          paragraph: { spacing: { after: 20 }, indent: { start: tw(3), hanging: tw(3) } },
        },
        { id: 'Caption', name: 'Lexicon Caption', basedOn: 'Normal', paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 120 } } },
      ],
      characterStyles: [
        { id: 'Headword', name: 'Headword', run: { font, bold: true, boldComplexScript: true, size: Math.round(size * L.headwordScale), sizeComplexScript: Math.round(size * L.headwordScale), ...styleProps(L.styles.headword) } },
        { id: 'IndexWord', name: 'IndexWord', run: { font, bold: true, boldComplexScript: true, ...styleProps(L.styles.indexWord) } },
      ],
    },
    sections: sections.length ? sections : [{ children: [new Paragraph({})] }],
  });

  const buf = await Packer.toBuffer(doc);
  return patchDocx(new Uint8Array(buf), rtl);
}

/**
 * Features the docx library does not expose:
 *  - <w:mirrorMargins/> so inner/outer margins alternate on facing pages;
 *  - <w:bidi/> on every section of an RTL book (columns run right to left,
 *    binding on the right).
 */
export function patchDocx(data: Uint8Array, rtl: boolean): Uint8Array {
  const files = unzipSync(data);
  const settings = strFromU8(files['word/settings.xml']);
  if (!settings.includes('w:mirrorMargins')) {
    files['word/settings.xml'] = strToU8(settings.replace(/<w:settings([^>]*)>/, '<w:settings$1><w:mirrorMargins/>'));
  }
  if (rtl) {
    const doc = strFromU8(files['word/document.xml']);
    // w:bidi belongs after w:docGrid/w:cols/titlePg in sectPr; appending at the end of sectPr is accepted by Word.
    files['word/document.xml'] = strToU8(doc.replace(/<\/w:sectPr>/g, '<w:bidi/></w:sectPr>'));
  }
  return zipSync(files, { level: 6 });
}
