/**
 * How an entry is typeset:
 *
 *   كِتَابٌ¹ /kiˈtaːb/ اسم؛ ج كُتُب [ك ت ب]  ١. (أدب) livre | book ◆ قرأتُ كتابًا — J'ai lu un livre.  ٢. …  ← مرادف: سِفْر
 *
 * `entryRuns` turns an entry into a flat list of styled runs. Both outputs
 * are built from those runs: HTML (preview and PDF) via `renderEntryHtml`
 * and Word paragraphs (see main/export/docx.ts), so they always match.
 */
import type { EntryDoc, EntryImage, FieldDef } from '../types';
import { formatNumber, type NumeralStyle } from '../lang/numerals';
import { formatRoot } from '../lang/arabic/root';
import { isRtlLanguage, listSep, scriptOf } from '../lang/sortKey';
import { CONTENT_STRINGS, metaLangFor } from '../i18n/content';

export type RunClass =
  | 'hw' | 'hom' | 'ipa' | 'gram' | 'root' | 'custom' | 'sn' | 'label' | 'def' | 'tr' | 'langsep'
  | 'exmark' | 'exs' | 'ext' | 'rel' | 'reltype' | 'relw' | 'fnref' | 'sep';

export interface Run {
  t: string;
  cls: RunClass;
  /** Content language (sets direction and font). Absent for neutral separators. */
  lang?: string;
  /** Footnote id for 'fnref' runs. */
  fn?: string;
}

export interface RenderContext {
  sourceLang: string;
  targetLangs: string[];
  fields: FieldDef[];
  /** Printed label of a select option (e.g. pos=noun → «اسم»). */
  optionLabel: (fieldKey: string, code: string) => string;
  /** Printed label of a relation type (e.g. «مرادف», «انظر»). */
  relationLabel: (type: string) => string;
  /** Printed label of a field (used for custom fields). */
  fieldLabel: (f: FieldDef) => string;
  numerals: NumeralStyle;
  showRoot: boolean;
  /** Id of the entry to highlight (the one being edited). */
  activeId?: string;
}

/** Render context whose labels come from the printed metalanguage of the dictionary. */
export function makeRenderContext(opts: {
  sourceLang: string; targetLangs: string[]; fields: FieldDef[]; showRoot: boolean; numerals?: NumeralStyle; activeId?: string;
}): RenderContext {
  const meta = metaLangFor(opts.sourceLang);
  const s = CONTENT_STRINGS[meta];
  return {
    ...opts,
    numerals: opts.numerals ?? (opts.sourceLang === 'ar' ? 'arabic-indic' : scriptOf(opts.sourceLang) === 'Adlm' ? 'adlam' : 'western'),
    optionLabel: (key, code) => s.options[key]?.[code] ?? code,
    relationLabel: (type) => s.relationTypes[type] ?? type,
    fieldLabel: (f) => f.labels[meta] || f.labels.en || f.labels.ar || f.key,
  };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export const dirOf = (lang: string) => (isRtlLanguage(lang) ? 'rtl' : 'ltr');

function fieldValues(f: FieldDef, raw: string, ctx: RenderContext): string[] {
  if (!raw) return [];
  if (f.type === 'multiselect') {
    try { return (JSON.parse(raw) as string[]).map((c) => ctx.optionLabel(f.key, c)); } catch { return [raw]; }
  }
  if (f.type === 'select') return [ctx.optionLabel(f.key, raw)];
  if (f.type === 'bool') return raw === 'true' ? [ctx.fieldLabel(f)] : [];
  return [raw];
}

/** The entry as a flat sequence of styled runs. */
export function entryRuns(e: EntryDoc, ctx: RenderContext): Run[] {
  const src = ctx.sourceLang;
  const rtl = isRtlLanguage(src);
  const comma = listSep(src);
  const semi = scriptOf(src) === 'Adlm' ? '⁏ ' : rtl ? '؛ ' : '; ';
  const visible = (level: 'entry' | 'sense') => ctx.fields.filter((f) => f.visible && f.level === level);
  const out: Run[] = [];
  const sp = () => out.push({ t: ' ', cls: 'sep' });

  out.push({ t: e.headword.trim(), cls: 'hw', lang: src });
  if (e.homonymNo) out.push({ t: formatNumber(e.homonymNo, ctx.numerals), cls: 'hom', lang: src });

  const entryFields = visible('entry');
  const has = (k: string) => entryFields.some((f) => f.key === k) && Boolean(e.fields[k]);
  if (has('ipa')) { sp(); out.push({ t: `/${e.fields.ipa.replace(/^\/|\/$/g, '')}/`, cls: 'ipa', lang: 'und' }); }

  const gram = entryFields.filter((f) => ['pos', 'gender', 'number'].includes(f.key)).flatMap((f) => fieldValues(f, e.fields[f.key] ?? '', ctx));
  const pluralAbbr = CONTENT_STRINGS[metaLangFor(src)].print.sym.pluralAbbr;
  const gramText = [gram.join(comma), has('pattern') ? e.fields.pattern : '', has('plural') ? `${pluralAbbr} ${e.fields.plural}` : '']
    .filter(Boolean).join(semi);
  if (gramText) { sp(); out.push({ t: gramText, cls: 'gram', lang: src }); }
  if (ctx.showRoot && e.root.trim()) { sp(); out.push({ t: `[${formatRoot(e.root)}]`, cls: 'root', lang: 'ar' }); }

  const custom = entryFields.filter((f) => !f.builtin).flatMap((f) => {
    const v = fieldValues(f, e.fields[f.key] ?? '', ctx);
    return v.length ? [`${ctx.fieldLabel(f)}: ${v.join(comma)}`] : [];
  });
  if (custom.length) { sp(); out.push({ t: custom.join(semi), cls: 'custom', lang: src }); }

  const numbered = e.senses.length > 1;
  for (const [i, s] of e.senses.entries()) {
    if (numbered) { sp(); out.push({ t: `${formatNumber(i + 1, ctx.numerals)}.`, cls: 'sn', lang: src }); }
    const labels = visible('sense').flatMap((f) => fieldValues(f, s.fields[f.key] ?? '', ctx));
    if (labels.length) { sp(); out.push({ t: `(${labels.join(comma)})`, cls: 'label', lang: src }); }
    if (s.definition.trim()) { sp(); out.push({ t: s.definition.trim(), cls: 'def', lang: src }); }
    let firstLang = true;
    for (const lang of ctx.targetLangs) {
      const trs = s.translations.filter((t) => t.lang === lang && t.text.trim()).map((t) => t.text.trim());
      if (!trs.length) continue;
      if (!firstLang) out.push({ t: ' | ', cls: 'langsep' }); else sp();
      out.push({ t: trs.join(listSep(lang)), cls: 'tr', lang });
      firstLang = false;
    }
    for (const x of s.examples) {
      const srcText = x.texts[src]?.trim();
      const trs = ctx.targetLangs.filter((l) => x.texts[l]?.trim());
      if (!srcText && !trs.length) continue;
      sp(); out.push({ t: '◆', cls: 'exmark' });
      if (srcText) { sp(); out.push({ t: srcText, cls: 'exs', lang: src }); }
      for (const l of trs) { out.push({ t: ' — ', cls: 'sep' }); out.push({ t: x.texts[l].trim(), cls: 'ext', lang: l }); }
    }
  }

  const rel = e.relations.filter((r) => r.toText.trim());
  if (rel.length) {
    const byType = new Map<string, string[]>();
    for (const r of rel) byType.set(r.type, [...(byType.get(r.type) ?? []), r.toText.trim()]);
    sp(); out.push({ t: rtl ? '←' : '→', cls: 'rel' });
    let first = true;
    for (const [type, words] of byType) {
      out.push({ t: first ? ' ' : semi, cls: 'sep' });
      out.push({ t: `${ctx.relationLabel(type)}:`, cls: 'reltype', lang: src });
      sp();
      words.forEach((w, k) => {
        if (k) out.push({ t: comma, cls: 'sep' });
        out.push({ t: w, cls: 'relw', lang: src });
      });
      first = false;
    }
  }

  e.footnotes.forEach((f, i) => out.push({ t: formatNumber(i + 1, ctx.numerals), cls: 'fnref', fn: f.id }));
  return out;
}

/** HTML for a list of runs. Footnote and homonym numbers are superscripts. */
export function runsToHtml(runs: Run[]): string {
  return runs.map((r) => {
    const text = escapeHtml(r.t);
    if (r.cls === 'sep') return text;
    if (r.cls === 'fnref') return `<sup class="lx-fnref" data-fn="${escapeHtml(r.fn ?? '')}">${text}</sup>`;
    const tag = r.cls === 'hom' ? 'sup' : 'span';
    const attrs = r.lang && r.lang !== 'und' ? ` lang="${r.lang}" dir="${dirOf(r.lang)}"` : r.lang === 'und' ? ' dir="ltr"' : '';
    return `<${tag} class="lx-${r.cls}"${attrs}>${text}</${tag}>`;
  }).join('');
}

export function renderEntryHtml(e: EntryDoc, ctx: RenderContext): string {
  const cls = `lx-entry${ctx.activeId === e.id ? ' lx-active' : ''}`;
  const src = ctx.sourceLang;
  return `<article class="${cls}" data-id="${escapeHtml(e.id)}" lang="${src}" dir="${dirOf(src)}">${runsToHtml(entryRuns(e, ctx))}</article>`;
}

/** URL under which the app serves an image stored in the project file. */
export const mediaUrl = (mediaId: string) => `lexmedia://media/${encodeURIComponent(mediaId)}`;

/**
 * Illustration of an entry. Width is a share of the column; the aspect ratio
 * is fixed from the stored image size so the layout never waits for loading.
 */
export function renderFigureHtml(img: EntryImage, ratio: number, ctx: RenderContext, entryId: string): string {
  const margin = img.align === 'start' ? 'margin-inline-end:auto' : img.align === 'end' ? 'margin-inline-start:auto' : 'margin-inline:auto';
  const cap = img.caption.trim() ? `<figcaption lang="${ctx.sourceLang}" dir="${dirOf(ctx.sourceLang)}">${escapeHtml(img.caption)}</figcaption>` : '';
  return `<figure class="lx-fig" data-entry="${escapeHtml(entryId)}" style="width:${Math.max(10, Math.min(100, img.sizePct))}%;${margin}">`
    + `<img src="${mediaUrl(img.mediaId)}" alt="" style="aspect-ratio:${ratio.toFixed(4)}" />${cap}</figure>`;
}

/** Footnotes of a list of entries, numbered in order (used by the quick preview). */
export function renderFootnotesHtml(entries: EntryDoc[], ctx: RenderContext): string {
  const notes = entries.flatMap((e) => e.footnotes.map((f, i) => ({ n: i + 1, hw: e.headword, text: f.text })));
  if (!notes.length) return '';
  return `<div class="lx-footnotes" dir="${dirOf(ctx.sourceLang)}">${notes.map((n) =>
    `<p><sup>${formatNumber(n.n, ctx.numerals)}</sup> <b>${escapeHtml(n.hw)}</b>: ${escapeHtml(n.text)}</p>`).join('')}</div>`;
}
