/**
 * Bulk editing of many entries at once (pure functions, used by the
 * "Find & replace" and "Edit a field" dialogs and covered by unit tests).
 */
import type { EntryDoc, EntryStatus, FieldDef } from './types';

// ───────────────────────── find & replace ─────────────────────────

export type ReplaceTarget = 'headword' | 'translation' | 'definition' | 'example' | 'footnote' | 'root' | 'fields';
export const REPLACE_TARGETS: ReplaceTarget[] = ['headword', 'translation', 'definition', 'example', 'footnote', 'root', 'fields'];

export interface FindOptions {
  find: string;
  replace: string;
  targets: ReplaceTarget[];
  /** Only translations / example texts in this language ('' = all languages). */
  lang: string;
  matchCase: boolean;
  wholeWord: boolean;
  regex: boolean;
  /** Arabic: «كتب» also matches «كَتَبَ» (diacritics and tatweel between letters are ignored). */
  ignoreMarks: boolean;
}

export const defaultFindOptions = (): FindOptions => ({
  find: '', replace: '', targets: ['headword', 'translation', 'definition', 'example', 'footnote'], lang: '',
  matchCase: false, wholeWord: false, regex: false, ignoreMarks: true,
});

/** Arabic diacritics, Quranic marks and tatweel. */
const MARKS = '[\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]';
const MARK_RE = new RegExp(MARKS, 'g');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The search as a global regular expression, or an error message for an invalid pattern. */
export function buildMatcher(o: FindOptions): RegExp | { error: string } | null {
  if (!o.find) return null;
  let src: string;
  if (o.regex) src = o.find;
  else if (o.ignoreMarks) {
    const chars = [...o.find.replace(MARK_RE, '')];
    if (!chars.length) return null;
    src = chars.map((c) => `${escapeRe(c)}${MARKS}*`).join('');
  } else src = escapeRe(o.find);
  if (o.wholeWord) src = `(?<![\\p{L}\\p{M}\\p{N}])(?:${src})(?![\\p{L}\\p{M}\\p{N}])`;
  try {
    const re = new RegExp(src, `gu${o.matchCase ? '' : 'i'}`);
    if (re.test('')) return { error: 'empty-match' };
    return re;
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export interface Hit {
  entryId: string;
  headword: string;
  /** Where: 'headword', 'translation:fr', 'definition#2', 'example:ar#1', 'footnote', 'root', 'field:pos'. */
  where: string;
  before: string;
  after: string;
}

/**
 * Replace in one entry. Returns the new entry (or null when nothing matched)
 * and every changed text with its location.
 */
export function replaceInEntry(doc: EntryDoc, re: RegExp, o: FindOptions, fields: FieldDef[] = []): { doc: EntryDoc | null; hits: Hit[] } {
  const hits: Hit[] = [];
  const on = (t: ReplaceTarget) => o.targets.includes(t);
  const sub = (text: string, where: string): string => {
    if (!text) return text;
    re.lastIndex = 0;
    if (!re.test(text)) return text;
    re.lastIndex = 0;
    const after = o.regex ? text.replace(re, o.replace) : text.replace(re, () => o.replace);
    if (after !== text) hits.push({ entryId: doc.id, headword: doc.headword, where, before: text, after });
    return after;
  };
  const langOk = (l: string) => !o.lang || o.lang === l;
  const textFields = new Set(fields.filter((f) => f.type === 'text').map((f) => f.key));
  const subFields = (rec: Record<string, string>) => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, on('fields') && textFields.has(k) ? sub(v, `field:${k}`) : v]));

  const next: EntryDoc = {
    ...doc,
    headword: on('headword') ? sub(doc.headword, 'headword') : doc.headword,
    root: on('root') ? sub(doc.root, 'root') : doc.root,
    fields: subFields(doc.fields),
    senses: doc.senses.map((s, si) => ({
      ...s,
      definition: on('definition') ? sub(s.definition, `definition#${si + 1}`) : s.definition,
      translations: s.translations.map((t) => (on('translation') && langOk(t.lang) ? { ...t, text: sub(t.text, `translation:${t.lang}#${si + 1}`) } : t)),
      examples: s.examples.map((x) => (on('example')
        ? { ...x, texts: Object.fromEntries(Object.entries(x.texts).map(([l, v]) => [l, langOk(l) ? sub(v, `example:${l}#${si + 1}`) : v])) }
        : x)),
      fields: subFields(s.fields),
    })),
    footnotes: doc.footnotes.map((f) => (on('footnote') ? { ...f, text: sub(f.text, 'footnote') } : f)),
  };
  if (next.headword.trim() === '') return { doc: null, hits: [] }; // never empty a headword
  return { doc: hits.length ? next : null, hits };
}

// ───────────────────────── set a field ─────────────────────────

export interface SetFieldSpec {
  /** 'status' | 'root' | 'field:<key>' */
  target: string;
  /** New value ('' with mode 'clear'). Multiselect: JSON array. */
  value: string;
  mode: 'set' | 'clear';
  /** Do not overwrite a value that is already filled in. */
  onlyEmpty: boolean;
}

/** Set (or clear) a field in one entry; null when nothing changes. Sense-level fields are set on every sense. */
export function setFieldInEntry(doc: EntryDoc, spec: SetFieldSpec, fields: FieldDef[]): EntryDoc | null {
  const value = spec.mode === 'clear' ? '' : spec.value;
  if (spec.target === 'status') {
    if (spec.mode === 'clear' || doc.status === value) return null;
    return { ...doc, status: value as EntryStatus };
  }
  if (spec.target === 'root') {
    if (doc.root === value || (spec.onlyEmpty && doc.root)) return null;
    return { ...doc, root: value };
  }
  const key = spec.target.replace(/^field:/, '');
  const def = fields.find((f) => f.key === key);
  if (!def) return null;
  const apply = (rec: Record<string, string>): Record<string, string> | null => {
    const cur = rec[key] ?? '';
    if (cur === value || (spec.onlyEmpty && cur)) return null;
    const out = { ...rec };
    if (value) out[key] = value; else delete out[key];
    return out;
  };
  if (def.level === 'entry') {
    const f = apply(doc.fields);
    return f ? { ...doc, fields: f } : null;
  }
  let changed = false;
  const senses = doc.senses.map((s) => {
    const f = apply(s.fields);
    if (!f) return s;
    changed = true;
    return { ...s, fields: f };
  });
  return changed ? { ...doc, senses } : null;
}
