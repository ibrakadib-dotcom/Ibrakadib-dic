/**
 * Renders an entry as print-style HTML, the way it will appear on the page:
 *
 *   كِتَابٌ¹ /kiˈtaːb/ اسم، مذكر؛ ج كُتُب [ك ت ب]  ١. (أدب) livre; book ◆ قرأتُ كتابًا — J'ai lu un livre.  ٢. …  ← مرادف: سِفْر
 *
 * Pure function, no DOM: the same output feeds the live preview now and the
 * paged PDF/Word export later. All user text is HTML-escaped.
 */
import type { EntryDoc, FieldDef } from '../types';
import { formatNumber, type NumeralStyle } from '../lang/numerals';
import { formatRoot } from '../lang/arabic/root';
import { isRtlLanguage } from '../lang/sortKey';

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

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const dirOf = (lang: string) => (isRtlLanguage(lang) ? 'rtl' : 'ltr');
const span = (cls: string, text: string, lang?: string) =>
  `<span class="${cls}"${lang ? ` lang="${lang}" dir="${dirOf(lang)}"` : ''}>${escapeHtml(text)}</span>`;

function fieldValues(f: FieldDef, raw: string, ctx: RenderContext): string[] {
  if (!raw) return [];
  if (f.type === 'multiselect') {
    try { return (JSON.parse(raw) as string[]).map((c) => ctx.optionLabel(f.key, c)); } catch { return [raw]; }
  }
  if (f.type === 'select') return [ctx.optionLabel(f.key, raw)];
  if (f.type === 'bool') return raw === 'true' ? [ctx.fieldLabel(f)] : [];
  return [raw];
}

export function renderEntryHtml(e: EntryDoc, ctx: RenderContext): string {
  const src = ctx.sourceLang;
  const sep = isRtlLanguage(src) ? '، ' : ', ';
  const semi = isRtlLanguage(src) ? '؛ ' : '; ';
  const visible = (level: 'entry' | 'sense') => ctx.fields.filter((f) => f.visible && f.level === level);
  const parts: string[] = [];

  const hom = e.homonymNo ? `<sup class="lx-hom">${formatNumber(e.homonymNo, ctx.numerals)}</sup>` : '';
  parts.push(`<span class="lx-hw" lang="${src}" dir="${dirOf(src)}">${escapeHtml(e.headword)}${hom}</span>`);

  const entryFields = visible('entry');
  const ipa = entryFields.find((f) => f.key === 'ipa');
  if (ipa && e.fields.ipa) parts.push(span('lx-ipa', `/${e.fields.ipa.replace(/^\/|\/$/g, '')}/`));

  const gram = entryFields
    .filter((f) => ['pos', 'gender', 'number'].includes(f.key))
    .flatMap((f) => fieldValues(f, e.fields[f.key] ?? '', ctx));
  const plural = entryFields.find((f) => f.key === 'plural') && e.fields.plural
    ? `${isRtlLanguage(src) ? 'ج' : 'pl.'} ${e.fields.plural}` : '';
  const pattern = entryFields.find((f) => f.key === 'pattern') && e.fields.pattern ? e.fields.pattern : '';
  const gramText = [gram.join(sep), pattern, plural].filter(Boolean).join(semi);
  if (gramText) parts.push(span('lx-gram', gramText, src));
  if (ctx.showRoot && e.root) parts.push(span('lx-root', `[${formatRoot(e.root)}]`, 'ar'));

  const custom = entryFields.filter((f) => !f.builtin).flatMap((f) => {
    const v = fieldValues(f, e.fields[f.key] ?? '', ctx);
    return v.length ? [`${ctx.fieldLabel(f)}: ${v.join(sep)}`] : [];
  });
  if (custom.length) parts.push(span('lx-custom', custom.join(semi), src));

  const numbered = e.senses.length > 1;
  e.senses.forEach((s, i) => {
    const bits: string[] = [];
    if (numbered) bits.push(`<span class="lx-sn">${formatNumber(i + 1, ctx.numerals)}.</span>`);
    const labels = visible('sense').flatMap((f) => fieldValues(f, s.fields[f.key] ?? '', ctx));
    if (labels.length) bits.push(span('lx-label', `(${labels.join(sep)})`, src));
    if (s.definition) bits.push(span('lx-def', s.definition, src));
    const groups = ctx.targetLangs.flatMap((lang) => {
      const trs = s.translations.filter((t) => t.lang === lang && t.text.trim()).map((t) => t.text.trim());
      return trs.length ? [span('lx-tr', trs.join(isRtlLanguage(lang) ? '، ' : ', '), lang)] : [];
    });
    // Languages are separated by a light vertical bar so «livre | book» stays readable in any direction.
    if (groups.length) bits.push(groups.join('<span class="lx-langsep">\u00A0| </span>'));
    for (const x of s.examples) {
      const srcText = x.texts[src]?.trim();
      const trs = ctx.targetLangs.map((l) => x.texts[l]?.trim() ? span('lx-ext', x.texts[l].trim(), l) : '').filter(Boolean);
      if (!srcText && !trs.length) continue;
      bits.push(`<span class="lx-ex">◆ ${srcText ? span('lx-exs', srcText, src) : ''}${trs.length ? ` — ${trs.join(' — ')}` : ''}</span>`);
    }
    parts.push(`<span class="lx-sense">${bits.join(' ')}</span>`);
  });

  const rel = e.relations.filter((r) => r.toText.trim());
  if (rel.length) {
    const byType = new Map<string, string[]>();
    for (const r of rel) byType.set(r.type, [...(byType.get(r.type) ?? []), r.toText]);
    const txt = [...byType].map(([type, words]) =>
      `<span class="lx-reltype">${escapeHtml(ctx.relationLabel(type))}:</span> ${words.map((w) => span('lx-relw', w, src)).join(sep)}`);
    parts.push(`<span class="lx-rel">${isRtlLanguage(src) ? '←' : '→'} ${txt.join(semi)}</span>`);
  }

  e.footnotes.forEach((_, i) => parts.push(`<sup class="lx-fnref">${formatNumber(i + 1, ctx.numerals)}</sup>`));

  const cls = `lx-entry${ctx.activeId === e.id ? ' lx-active' : ''}`;
  return `<article class="${cls}" data-id="${escapeHtml(e.id)}" lang="${src}" dir="${dirOf(src)}">${parts.join(' ')}</article>`;
}

/** Footnotes of a list of entries, numbered in order. */
export function renderFootnotesHtml(entries: EntryDoc[], ctx: RenderContext): string {
  const notes = entries.flatMap((e) => e.footnotes.map((f, i) => ({ n: i + 1, hw: e.headword, text: f.text })));
  if (!notes.length) return '';
  return `<div class="lx-footnotes" dir="${dirOf(ctx.sourceLang)}">${notes.map((n) =>
    `<p><sup>${formatNumber(n.n, ctx.numerals)}</sup> <b>${escapeHtml(n.hw)}</b>: ${escapeHtml(n.text)}</p>`).join('')}</div>`;
}
