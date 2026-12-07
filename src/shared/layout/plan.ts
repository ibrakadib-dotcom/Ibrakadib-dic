/**
 * Publication plan: the whole book as sections of blocks, ready to be
 * paginated. Pure (no DOM), so it is unit-tested; the paginator only
 * measures and places what this module produces.
 */
import type { EntryDoc, MediaInfo, ProjectSettings } from '../types';
import { sourceLanguage, targetLanguages } from '../types';
import type { FieldDef } from '../types';
import { isRtlLanguage } from '../lang/sortKey';
import { formatNumber, type NumeralStyle } from '../lang/numerals';
import { CONTENT_STRINGS, fill, metaLangFor } from '../i18n/content';
import { dirOf, entryRuns, escapeHtml, makeRenderContext, renderFigureHtml, runsToHtml, type RenderContext } from './entryHtml';
import { buildReverseIndex } from './reverseIndex';
import type { ChapterMode, FrontMatter, LayoutSettings } from './settings';

export type BlockKind = 'entry' | 'figure' | 'chapter' | 'heading' | 'para' | 'tocline' | 'index' | 'fixed';

export interface Block {
  kind: BlockKind;
  html: string;
  /** Entry id (entry/figure blocks) — used for page references. */
  entryId?: string;
  /** Word shown in the running head when this block is on the page. */
  guide?: string;
  chapter?: string;
  footnotes?: { id: string; html: string }[];
  /** Never split across columns. */
  atomic?: boolean;
  /** TOC key of the anchor this block starts (e.g. 'chapter:ك', 'sec:intro'). */
  anchor?: string;
}

export type SectionKind = 'front' | 'body' | 'back';

export interface Section {
  key: string;
  kind: SectionKind;
  title: string;
  inToc: boolean;
  columns: 1 | 2 | 3;
  lang: string;
  dir: 'rtl' | 'ltr';
  /** 'recto' starts on a right-hand page (left-hand in RTL books), inserting a blank page if needed. */
  start: 'page' | 'recto';
  runningHead: 'guides' | 'title' | 'none';
  folio: boolean;
  thumbs: boolean;
  chapterMode: ChapterMode;
  numerals: NumeralStyle;
  /** Each block fills one page on its own (title page, copyright page). */
  fixed?: boolean;
  blocks: Block[];
}

export interface PlanInput {
  settings: ProjectSettings;
  fields: FieldDef[];
  layout: LayoutSettings;
  frontMatter: FrontMatter;
  entries: EntryDoc[];
  media: MediaInfo[];
  includeFrontMatter: boolean;
  includeIndexes: boolean;
  /** The entries continue this chapter (partial previews): no heading for it. */
  continuesChapter?: string;
  /** All chapters of the whole book (partial previews), for thumb-tab positions. */
  allChapters?: string[];
}

export interface Plan {
  sections: Section[];
  /** All chapters of the body, in order (for the thumb index). */
  chapters: string[];
  bookDir: 'rtl' | 'ltr';
  ctx: RenderContext;
}

const paras = (text: string, lang: string) =>
  text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p): Block => ({ kind: 'para', html: `<p class="lx-para" lang="${lang}" dir="${dirOf(lang)}">${escapeHtml(p).replace(/\n/g, '<br>')}</p>` }));

const heading = (text: string, lang: string, anchor?: string): Block =>
  ({ kind: 'heading', atomic: true, anchor, html: `<h2 class="lx-heading" lang="${lang}" dir="${dirOf(lang)}">${escapeHtml(text)}</h2>` });

export function buildPlan(input: PlanInput): Plan {
  const { settings, layout, frontMatter: fm } = input;
  const src = sourceLanguage(settings);
  const targets = targetLanguages(settings);
  const meta = metaLangFor(src);
  const S = CONTENT_STRINGS[meta];
  const bookDir = dirOf(src);
  const ctx = makeRenderContext({ sourceLang: src, targetLangs: targets, fields: input.fields, showRoot: settings.showRoot, numerals: layout.numbering.body });
  const mediaById = new Map(input.media.map((m) => [m.id, m]));
  const sections: Section[] = [];
  const base = { lang: src, dir: bookDir, chapterMode: layout.chapterMode } as const;
  const front = (key: string, title: string, blocks: Block[], extra: Partial<Section> = {}): Section => ({
    ...base, key, kind: 'front', title, inToc: true, columns: 1, start: 'recto', runningHead: 'title', folio: true,
    thumbs: false, numerals: layout.numbering.front, blocks, ...extra,
  });

  // ── front matter ──
  if (input.includeFrontMatter) {
    const title = fm.title || settings.title;
    if (fm.titlePage) {
      sections.push(front('title', title, [{
        kind: 'fixed',
        html: `<div class="lx-titlepage" lang="${src}" dir="${bookDir}">
          <div class="lx-tp-main"><h1>${escapeHtml(title)}</h1>${fm.subtitle ? `<p class="lx-tp-sub">${escapeHtml(fm.subtitle)}</p>` : ''}
          ${fm.authors ? `<p class="lx-tp-auth">${escapeHtml(fm.authors)}</p>` : ''}</div>
          <div class="lx-tp-pub">${escapeHtml([fm.publisher, fm.place, fm.year].filter(Boolean).join(' — '))}</div></div>`,
      }], { inToc: false, runningHead: 'none', folio: false, fixed: true }));
    }
    if (fm.copyrightPage) {
      const rows = [
        [S.print.edition, fm.edition], [S.print.publisher, fm.publisher], [S.print.place, fm.place],
        [S.print.year, fm.year], [S.print.isbn, fm.isbn],
      ].filter(([, v]) => v).map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join('');
      sections.push(front('copyright', '', [{
        kind: 'fixed',
        html: `<div class="lx-copyright" lang="${src}" dir="${bookDir}"><p class="lx-cr-title">${escapeHtml(title)}${fm.authors ? ` — ${escapeHtml(fm.authors)}` : ''}</p>
          <table>${rows}</table><p>${escapeHtml(fm.copyright || `© ${fm.year} ${fm.publisher || fm.authors}`)}</p><p>${escapeHtml(S.print.rights)}</p></div>`,
      }], { inToc: false, runningHead: 'none', folio: false, fixed: true, start: 'page' }));
    }
    if (fm.toc) sections.push(front('toc', S.print.toc, [], { inToc: false })); // filled below, once all sections exist
    if (fm.introduction && fm.introductionText.trim()) {
      sections.push(front('intro', S.print.introduction, [heading(S.print.introduction, src, 'sec:intro'), ...paras(fm.introductionText, src)]));
    }
    if (fm.guide && fm.guideText.trim()) {
      sections.push(front('guide', S.print.guide, [heading(S.print.guide, src, 'sec:guide'), ...paras(fm.guideText, src)]));
    }
    if (fm.symbols) sections.push(front('symbols', S.print.symbols, symbolsBlocks(input, ctx, src)));
  }

  // ── dictionary body ──
  const body: Block[] = [];
  const chapters: string[] = input.continuesChapter ? [input.continuesChapter] : [];
  let lastChapter: string | null = input.continuesChapter ?? null;
  for (const e of input.entries) {
    if (!e.headword.trim()) continue;
    const chapter = e.chapter ?? '';
    if (chapter !== lastChapter) {
      chapters.push(chapter);
      body.push({
        kind: 'chapter', atomic: true, chapter, anchor: `chapter:${chapter}`,
        html: `<h2 class="lx-chapter" lang="${src}" dir="${bookDir}">${escapeHtml(chapter)}</h2>`,
      });
      lastChapter = chapter;
    }
    body.push({
      kind: 'entry', entryId: e.id, guide: e.headword.trim(), chapter,
      html: `<article class="lx-entry" data-id="${escapeHtml(e.id)}" lang="${src}" dir="${bookDir}">${runsToHtml(entryRuns(e, ctx))}</article>`,
      footnotes: e.footnotes.filter((f) => f.text.trim()).map((f) => ({
        id: f.id,
        html: `<p class="lx-fn" lang="${src}" dir="${bookDir}"><sup class="lx-fnno" data-fn="${escapeHtml(f.id)}"></sup> <b>${escapeHtml(e.headword)}</b>: ${escapeHtml(f.text)}</p>`,
      })),
    });
    for (const img of e.images) {
      const m = mediaById.get(img.mediaId);
      if (!m) continue;
      body.push({ kind: 'figure', atomic: true, entryId: e.id, chapter, html: renderFigureHtml(img, m.width / Math.max(1, m.height), ctx, e.id) });
    }
  }
  sections.push({
    ...base, key: 'body', kind: 'body', title: S.print.dictionary, inToc: false, columns: layout.columns,
    start: layout.bodyOnRecto ? 'recto' : 'page', runningHead: layout.runningHead ? 'guides' : 'none', folio: true,
    thumbs: layout.thumbIndex, numerals: layout.numbering.body, blocks: body,
  });

  // ── reverse indexes ──
  if (input.includeIndexes) {
    for (const lang of input.frontMatter.reverseIndexes.filter((l) => targets.includes(l))) {
      const items = buildReverseIndex(input.entries, lang);
      if (!items.length) continue;
      const title = fill(S.print.reverseIndex, { lang: S.languages[lang] ?? lang });
      const blocks: Block[] = [heading(title, src, `sec:index-${lang}`)];
      let last = '';
      for (const it of items) {
        if (it.chapter !== last) {
          blocks.push({ kind: 'chapter', atomic: true, chapter: it.chapter, html: `<h3 class="lx-ixchapter" dir="${dirOf(lang)}">${escapeHtml(it.chapter)}</h3>` });
          last = it.chapter;
        }
        const refs = it.refs.map((r) =>
          `<span class="lx-ixref" lang="${src}" dir="${bookDir}">${escapeHtml(r.headword)}${r.homonymNo ? `<sup>${formatNumber(r.homonymNo, ctx.numerals)}</sup>` : ''}</span>`
          + ` <span class="lx-pg" data-entry="${escapeHtml(r.entryId)}"></span>`).join(isRtlLanguage(src) ? '، ' : ', ');
        blocks.push({
          kind: 'index', guide: it.text, chapter: it.chapter,
          html: `<p class="lx-ix" lang="${lang}" dir="${dirOf(lang)}"><span class="lx-ixw">${escapeHtml(it.text)}</span> ${refs}</p>`,
        });
      }
      sections.push({
        key: `index-${lang}`, kind: 'back', title, inToc: true, columns: input.frontMatter.reverseIndexColumns, lang, dir: dirOf(lang),
        start: 'recto', runningHead: 'guides', folio: true, thumbs: false, chapterMode: 'inline', numerals: layout.numbering.body, blocks,
      });
    }
  }

  // ── table of contents (needs the list of sections and chapters) ──
  const toc = sections.find((s) => s.key === 'toc');
  if (toc) {
    const line = (label: string, key: string, cls = '') =>
      ({ kind: 'tocline', atomic: true, html: `<div class="lx-toc ${cls}" dir="${bookDir}"><span class="lx-toct">${escapeHtml(label)}</span><span class="lx-tocdots"></span><span class="lx-tocpg" data-toc="${escapeHtml(key)}"></span></div>` }) as Block;
    toc.blocks = [heading(S.print.toc, src)];
    for (const s of sections) {
      if (s.key === 'body') {
        toc.blocks.push(line(S.print.dictionary, `chapter:${chapters[0] ?? ''}`, 'lx-toc-main'));
        for (const c of chapters) toc.blocks.push(line(fill(S.print.chapter, { c }), `chapter:${c}`, 'lx-toc-sub'));
      } else if (s.inToc && s.key !== 'toc') {
        toc.blocks.push(line(s.title, `sec:${s.key}`, 'lx-toc-main'));
      }
    }
  }
  return { sections, chapters: input.allChapters ?? chapters, bookDir, ctx };
}

/** Symbols page: the typographic conventions used in entries, plus the labels that actually occur. */
function symbolsBlocks(input: PlanInput, ctx: RenderContext, src: string): Block[] {
  const S = CONTENT_STRINGS[metaLangFor(src)].print;
  const n = (k: number) => formatNumber(k, ctx.numerals);
  const rows: [string, string][] = [
    ['◆', S.sym.example], [isRtlLanguage(src) ? '←' : '→', S.sym.reference], ['[ ]', S.sym.root],
    [S.sym.pluralAbbr, S.sym.plural], ['/ /', S.sym.ipa], [`${n(1)}.`, S.sym.sense], [`²`, S.sym.homonym],
  ];
  const used = new Set<string>();
  for (const e of input.entries) {
    for (const f of input.fields) {
      if (!f.visible || (f.type !== 'select' && f.type !== 'multiselect')) continue;
      const vals = f.level === 'entry' ? [e.fields[f.key]] : e.senses.map((s) => s.fields[f.key]);
      for (const v of vals) {
        if (!v) continue;
        const codes = f.type === 'multiselect' ? (() => { try { return JSON.parse(v) as string[]; } catch { return [v]; } })() : [v];
        for (const c of codes) used.add(ctx.optionLabel(f.key, c));
      }
    }
  }
  const dir = dirOf(src);
  const table = `<table class="lx-symbols" lang="${src}" dir="${dir}">${rows.map(([a, b]) => `<tr><th>${escapeHtml(a)}</th><td>${escapeHtml(b)}</td></tr>`).join('')}</table>`;
  const blocks: Block[] = [heading(S.symbols, src, 'sec:symbols'), { kind: 'para', atomic: true, html: table }];
  if (used.size) {
    blocks.push({ kind: 'para', atomic: true, html: `<h3 class="lx-subheading" lang="${src}" dir="${dir}">${escapeHtml(S.labels)}</h3>` });
    blocks.push({ kind: 'para', html: `<p class="lx-para" lang="${src}" dir="${dir}">${[...used].sort().map(escapeHtml).join(isRtlLanguage(src) ? '، ' : ', ')}</p>` });
  }
  return blocks;
}
