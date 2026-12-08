/**
 * Bulk editing of many entries at once (pure functions, used by the
 * "Find & replace" and "Edit a field" dialogs and covered by unit tests).
 */
import { newId, type EntryDoc, type EntryStatus, type FieldDef } from './types';
import { adlamToLatin, latinToAdlam } from './lang/adlam';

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

// ───────────────────────── change script (Latin ⇄ Adlam) ─────────────────────────

/**
 * Where a text lives: 'headword', 'tr:<lang>' (the translations of every
 * sense), 'ex:<lang>' (every example) or 'field:<key>' (a text field).
 */
export type ScriptSlot = string;

export interface ConvertSpec {
  from: ScriptSlot;
  to: ScriptSlot;
  direction: 'toAdlam' | 'toLatin';
  /** Do not overwrite text that is already there. */
  onlyEmpty: boolean;
}

const slotLevel = (slot: ScriptSlot, fields: FieldDef[]): 'entry' | 'sense' | 'example' =>
  slot === 'headword' ? 'entry'
    : slot.startsWith('tr:') ? 'sense'
      : slot.startsWith('ex:') ? 'example'
        : fields.find((f) => f.key === slot.slice(6))?.level === 'sense' ? 'sense' : 'entry';

/** Whether text can go from one slot to the other (examples only to examples). */
export function canConvert(spec: Pick<ConvertSpec, 'from' | 'to'>, fields: FieldDef[]): boolean {
  if (spec.from === spec.to) return false;
  const a = slotLevel(spec.from, fields);
  const b = slotLevel(spec.to, fields);
  return (a === 'example') === (b === 'example');
}

/**
 * Write a text in the other script: from one slot of an entry into another
 * (e.g. Fula translations in Latin → the Adlam translations), letter by letter
 * with latinToAdlam / adlamToLatin. Returns the new entry (null when nothing
 * changes) and what changed, for the preview.
 */
export function convertScriptInEntry(
  doc: EntryDoc, spec: ConvertSpec, fields: FieldDef[],
  convert: (s: string, dir: ConvertSpec['direction']) => string = (s, dir) => (dir === 'toAdlam' ? latinToAdlam(s) : adlamToLatin(s)),
): { doc: EntryDoc | null; hits: Hit[] } {
  if (!canConvert(spec, fields)) return { doc: null, hits: [] };
  const hits: Hit[] = [];
  const next: EntryDoc = structuredClone(doc);
  const conv = (s: string) => convert(s, spec.direction);
  const hit = (where: string, before: string, after: string) => hits.push({ entryId: doc.id, headword: doc.headword, where, before, after });
  const fieldKey = (slot: string) => slot.slice(6);

  // Examples: text of one language → another language of the same example.
  if (spec.from.startsWith('ex:')) {
    const [a, b] = [spec.from.slice(3), spec.to.slice(3)];
    next.senses.forEach((s, si) => s.examples.forEach((x) => {
      const src = x.texts[a]?.trim();
      if (!src) return;
      const cur = x.texts[b] ?? '';
      const out = conv(src);
      if (cur === out || (spec.onlyEmpty && cur.trim())) return;
      x.texts[b] = out;
      hit(`example:${b}#${si + 1}`, cur || src, out);
    }));
    return { doc: hits.length ? next : null, hits };
  }

  const read = (slot: string, sense: EntryDoc['senses'][number] | null): string[] => {
    if (slot === 'headword') return [next.headword];
    if (slot.startsWith('tr:')) return (sense?.translations ?? []).filter((t) => t.lang === slot.slice(3)).map((t) => t.text);
    return [(sense ? sense.fields : next.fields)[fieldKey(slot)] ?? ''];
  };
  const write = (slot: string, sense: EntryDoc['senses'][number] | null, values: string[], where: string) => {
    const cur = read(slot, sense).filter((v) => v.trim());
    if (spec.onlyEmpty && cur.length) return;
    if (cur.join('\n') === values.join('\n')) return;
    hit(where, cur.join(' / ') || read(spec.from, sense).join(' / ') || next.headword, values.join(' / '));
    if (slot === 'headword') { next.headword = values[0]; return; }
    if (slot.startsWith('tr:') && sense) {
      const lang = slot.slice(3);
      const old = sense.translations.filter((t) => t.lang === lang);
      const others = sense.translations.filter((t) => t.lang !== lang);
      sense.translations = [...others, ...values.map((text, i) => ({ id: old[i]?.id ?? newId(), lang, text }))];
      return;
    }
    const rec = sense ? sense.fields : next.fields;
    rec[fieldKey(slot)] = values.join(' / ');
  };

  const fromLevel = slotLevel(spec.from, fields);
  const toLevel = slotLevel(spec.to, fields);
  const values = (sense: EntryDoc['senses'][number] | null) =>
    read(spec.from, fromLevel === 'sense' ? sense ?? next.senses[0] ?? null : null).map((v) => v.trim()).filter(Boolean).map(conv);
  if (toLevel === 'entry') {
    const v = values(null);
    if (v.length) write(spec.to, null, spec.to === 'headword' ? [v[0]] : v, spec.to === 'headword' ? 'headword' : `field:${fieldKey(spec.to)}`);
  } else {
    next.senses.forEach((s, si) => {
      const v = values(s);
      if (v.length) write(spec.to, s, v, spec.to.startsWith('tr:') ? `translation:${spec.to.slice(3)}#${si + 1}` : `field:${fieldKey(spec.to)}`);
    });
  }
  if (next.headword.trim() === '') return { doc: null, hits: [] };
  return { doc: hits.length ? next : null, hits };
}
