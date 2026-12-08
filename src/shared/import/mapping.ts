/**
 * From a grid to dictionary entries.
 *
 *  1. guessMapping   proposes a target for every column (header names in
 *                    Arabic, French or English, or the content of the cells).
 *  2. convertGrid    builds entries row by row:
 *                    - a row without headword continues the previous entry (new sense);
 *                    - a cell can hold several senses ("1. … 2. …" or "…; …");
 *                    - select values are matched to field codes in any UI language;
 *                    - every problem is reported with its row number;
 *                    - duplicates are found inside the file and against the project.
 *  3. the main process commits the drafts (see main/import.ts), applying the
 *     duplicate policy to entries that already exist in the project.
 */
import { CONTENT_STRINGS } from '../i18n/content';
import { stripDiacritics } from '../lang/arabic/normalize';
import { isValidRoot } from '../lang/arabic/root';
import { searchNormalize } from '../lang/sortKey';
import {
  ENTRY_STATUSES, RELATION_TYPES, newId, sourceLanguage, targetLanguages,
  type EntryDoc, type EntryStatus, type Example, type FieldDef, type ProjectSettings, type RelationType, type Sense,
} from '../types';

// ───────────────────────── targets ─────────────────────────

/**
 * What a column is imported as, encoded as a string for <select>s and storage:
 * ignore | headword | root | sortAs | homonym | status | definition | footnote |
 * tr:<lang> | ex:<lang> | field:<key> | rel:<type>
 */
export type Target = string;

export type DupPolicy = 'merge' | 'skip' | 'homonym' | 'replace' | 'add';
export const DUP_POLICIES: DupPolicy[] = ['merge', 'skip', 'homonym', 'replace', 'add'];

export type SenseSplit = 'none' | 'semicolon' | 'numbers';

export interface ImportOptions {
  headerRow: boolean;
  /** A row with an empty headword adds a sense to the entry above. */
  continuation: boolean;
  senseSplit: SenseSplit;
  status: EntryStatus;
  duplicates: DupPolicy;
}

export const defaultImportOptions = (): ImportOptions => ({
  headerRow: true, continuation: true, senseSplit: 'numbers', status: 'draft', duplicates: 'merge',
});

export interface ImportContext {
  settings: ProjectSettings;
  fields: FieldDef[];
  /** Entries already in the project, for duplicate detection and cross-references. */
  existing: { id: string; headword: string; homonymNo: number | null }[];
}

export type IssueCode =
  | 'noHeadword' | 'unknownOption' | 'badNumber' | 'badStatus' | 'badRoot'
  | 'missingTranslation' | 'duplicateInFile' | 'duplicateInProject' | 'unresolvedRelation';

export interface ImportIssue {
  /** 1-based row number in the source (as shown by Excel). */
  row: number;
  level: 'error' | 'warning';
  code: IssueCode;
  column?: number;
  detail: string;
}

export interface DraftEntry {
  doc: EntryDoc;
  /** Source rows that built this entry. */
  rows: number[];
  /** Existing project entry with the same headword. */
  dupOf: string | null;
  /** 'same' = identical headword; 'possible' = same letters, one of them without diacritics. */
  dupKind: 'same' | 'possible' | null;
}

export interface ImportResult {
  drafts: DraftEntry[];
  issues: ImportIssue[];
  /** Values to add to select fields (field key → new options). */
  newOptions: Record<string, string[]>;
  stats: { rows: number; entries: number; senses: number; mergedInFile: number; skippedInFile: number; inProject: number; errors: number; warnings: number };
}

// ───────────────────────── normalisation helpers ─────────────────────────

/** Lower-case, no diacritics, no punctuation: for matching header names and option labels. */
export function keyText(s: string): string {
  return searchNormalize(s).replace(/[.\-_:()[\]'"’/\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

const hasMarks = (s: string) => stripDiacritics(s) !== s;

/**
 * Are two headwords the same word? Equal letters (ignoring hamza forms and
 * case) and either the same diacritics or one of them written without any:
 * «كتاب» matches «كِتَاب», but «كِتَاب» and «كُتَّاب» are different words.
 */
export function sameHeadword(a: string, b: string): 'same' | 'possible' | null {
  if (searchNormalize(a) !== searchNormalize(b)) return null;
  const da = a.trim().normalize('NFC'), db = b.trim().normalize('NFC');
  if (da === db || da.toLowerCase() === db.toLowerCase()) return 'same';
  if (!hasMarks(da) || !hasMarks(db)) return 'possible';
  return stripDiacritics(da) === stripDiacritics(db) ? null : 'possible';
}

// ───────────────────────── header guessing ─────────────────────────

const LANG_WORDS: Record<string, string[]> = {
  ar: ['arabic', 'arabe', 'العربية', 'عربي', 'عربية'],
  fr: ['french', 'français', 'francais', 'française', 'الفرنسية', 'فرنسي', 'فرنسية', 'fr'],
  en: ['english', 'anglais', 'الإنجليزية', 'الانجليزية', 'الإنكليزية', 'إنجليزي', 'انجليزي', 'en'],
  // before ff: «Fula (Adlam)» is Adlam, not Latin
  'ff-Adlm': ['adlam', 'adlm', 'أدلم', 'ادلم', 'ff-adlm', '𞤀𞤣𞤤𞤢𞤥'],
  'ff-Arab': ['ajami', 'ajamiya', 'عجمي', 'العجمي', 'عجمية', 'ff-arab'],
  ff: ['fula', 'fulah', 'fulani', 'fulfulde', 'pular', 'pulaar', 'peul', 'poular', 'الفولانية', 'فولاني', 'فولانية', 'البولار', 'بولار', 'الفلانية', 'ff'],
  es: ['spanish', 'espagnol', 'español', 'الإسبانية', 'اسباني'],
  de: ['german', 'allemand', 'deutsch', 'الألمانية', 'الماني'],
  it: ['italian', 'italien', 'italiano', 'الإيطالية'],
  tr: ['turkish', 'turc', 'türkçe', 'التركية'],
  fa: ['persian', 'persan', 'farsi', 'الفارسية'],
  ur: ['urdu', 'ourdou', 'الأردية'],
  ru: ['russian', 'russe', 'الروسية'],
  zh: ['chinese', 'chinois', 'الصينية'],
};

const ALIASES: Record<string, string[]> = {
  headword: ['headword', 'word', 'entry', 'lemma', 'term', 'mot', 'entrée', 'entree', 'vedette', 'terme', 'lemme',
    'الكلمة', 'كلمة', 'المدخل', 'مدخل', 'اللفظ', 'لفظ', 'المصطلح', 'مصطلح', 'الكلمة المدخل', 'اللفظة'],
  root: ['root', 'racine', 'الجذر', 'جذر', 'المادة'],
  sortAs: ['sort as', 'sort key', 'tri', 'clé de tri', 'الترتيب', 'ترتيب'],
  homonym: ['homonym', 'homonyme', 'homograph', 'المشترك', 'رقم المشترك', 'رقم المشترك اللفظي'],
  status: ['status', 'statut', 'état', 'etat', 'الحالة', 'حالة'],
  definition: ['definition', 'définition', 'meaning', 'gloss', 'التعريف', 'تعريف', 'المعنى', 'معنى', 'الشرح', 'شرح'],
  footnote: ['footnote', 'note', 'notes', 'remark', 'remarque', 'حاشية', 'الحاشية', 'هامش', 'الهامش', 'ملاحظة', 'ملاحظات'],
  example: ['example', 'examples', 'exemple', 'exemples', 'مثال', 'أمثلة', 'المثال', 'الأمثلة', 'شاهد', 'الشاهد'],
  translation: ['translation', 'traduction', 'equivalent', 'équivalent', 'الترجمة', 'ترجمة', 'المقابل', 'مقابل'],
  'rel:synonym': ['synonym', 'synonyms', 'synonyme', 'synonymes', 'مرادف', 'مرادفات', 'المرادف', 'المرادفات'],
  'rel:antonym': ['antonym', 'antonyms', 'antonyme', 'antonymes', 'contraire', 'ضد', 'أضداد', 'الضد', 'الأضداد', 'عكس'],
  'rel:see': ['see', 'voir', 'see also', 'voir aussi', 'انظر', 'إحالة', 'احالة'],
  'rel:compare': ['compare', 'comparer', 'cf', 'قارن'],
};

const aliasSet = (k: string) => new Set(ALIASES[k].map(keyText));
const ALIAS_KEYS = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, aliasSet(k)])) as Record<string, Set<string>>;

function langOf(h: string): string | null {
  const words = h.split(' ');
  for (const [lang, names] of Object.entries(LANG_WORDS)) {
    for (const n of names) {
      const k = keyText(n);
      if (k.length <= 2 ? words.includes(k) : h.includes(k)) return lang;
    }
  }
  return null;
}

const containsAlias = (h: string, key: string) => [...ALIAS_KEYS[key]].some((a) => a.length > 2 && h.includes(a));

/** Target for a header cell, or null when it is not recognised. */
export function targetForHeader(header: string, ctx: ImportContext): Target | null {
  const h = keyText(header);
  if (!h) return null;
  const src = sourceLanguage(ctx.settings);
  const targets = targetLanguages(ctx.settings);
  for (const key of ['headword', 'root', 'sortAs', 'homonym', 'status', 'definition', 'footnote']) if (ALIAS_KEYS[key].has(h)) return key;
  for (const key of ['rel:synonym', 'rel:antonym', 'rel:see', 'rel:compare']) if (ALIAS_KEYS[key].has(h)) return key;
  // Fields by label in any language or by key
  for (const f of ctx.fields) {
    if ([f.key, f.labels.ar, f.labels.fr, f.labels.en].some((l) => l && keyText(l) === h)) return `field:${f.key}`;
  }
  const lang = langOf(h);
  if (ALIAS_KEYS.example.has(h) || containsAlias(h, 'example')) {
    // «ترجمة المثال» / "example translation" → the example in the first target language
    if (containsAlias(h, 'translation')) return `ex:${lang && lang !== src ? lang : targets[0] ?? src}`;
    return `ex:${lang ?? src}`;
  }
  // A language not yet in the project is added on import.
  if (lang && lang !== src) return `tr:${lang}`;
  if (ALIAS_KEYS.translation.has(h) || containsAlias(h, 'translation')) return `tr:${lang && targets.includes(lang) ? lang : targets[0] ?? src}`;
  if (lang === src) return 'headword';
  for (const key of ['headword', 'definition', 'footnote', 'root']) if (containsAlias(h, key)) return key;
  for (const f of ctx.fields) {
    if ([f.labels.ar, f.labels.fr, f.labels.en].some((l) => l && keyText(l).length > 3 && h.includes(keyText(l)))) return `field:${f.key}`;
  }
  return null;
}

const ARABIC = /[؀-ۿ]/;
const LATIN = /[A-Za-zÀ-ÿ]/;
const ROOT_LIKE = /^[ء-ي](?:[\s\-.،,]*[ء-ي]){2,3}$/;

/** Is the first row a header? True when enough of its cells are recognised names. */
export function looksLikeHeader(rows: string[][], ctx: ImportContext): boolean {
  const first = rows[0] ?? [];
  const filled = first.filter((c) => c.trim());
  if (!filled.length) return false;
  const known = filled.filter((c) => targetForHeader(c, ctx)).length;
  return known >= Math.max(1, Math.ceil(filled.length / 3));
}

/**
 * Proposed target for each column: from the header when there is one,
 * otherwise from the cells (script, root-like values, select options).
 */
export function guessMapping(rows: string[][], ctx: ImportContext, headerRow: boolean): Target[] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const body = rows.slice(headerRow ? 1 : 0, (headerRow ? 1 : 0) + 200);
  const src = sourceLanguage(ctx.settings);
  const srcArabic = src === 'ar' || src === 'fa' || src === 'ur';
  const targets = targetLanguages(ctx.settings);
  const out: Target[] = Array.from({ length: width }, () => 'ignore');
  const used = new Set<string>();
  const take = (i: number, t: Target) => {
    const repeatable = t.startsWith('ex:') || t.startsWith('rel:') || t === 'footnote' || t === 'ignore';
    if (!repeatable && used.has(t)) return false;
    out[i] = t; used.add(t); return true;
  };
  if (headerRow) {
    rows[0]?.forEach((h, i) => { const t = targetForHeader(h, ctx); if (t) take(i, t); });
  }
  const aliases = optionAliases(ctx.fields);
  const nextTarget = () => targets.find((l) => !used.has(`tr:${l}`));
  for (let i = 0; i < width; i++) {
    if (out[i] !== 'ignore' || (headerRow && targetForHeader(rows[0]?.[i] ?? '', ctx))) continue;
    const cells = body.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    if (!cells.length) continue;
    const share = (re: RegExp) => cells.filter((c) => re.test(c)).length / cells.length;
    if (share(ROOT_LIKE) > 0.7 && !used.has('root')) { take(i, 'root'); continue; }
    const fieldHit = ctx.fields.find((f) => (f.type === 'select' || f.type === 'multiselect')
      && cells.filter((c) => aliases[f.key]?.has(keyText(c))).length / cells.length > 0.7);
    if (fieldHit && !used.has(`field:${fieldHit.key}`)) { take(i, `field:${fieldHit.key}`); continue; }
    const arabic = share(ARABIC), latin = share(LATIN);
    if (!used.has('headword') && (srcArabic ? arabic > 0.6 : latin > 0.6)) { take(i, 'headword'); continue; }
    const lang = nextTarget();
    if (lang && (isRtlScript(lang) ? arabic > 0.5 : latin > 0.5)) take(i, `tr:${lang}`);
  }
  if (!used.has('headword')) {
    const first = out.findIndex((t) => t === 'ignore');
    if (first >= 0) out[first] = 'headword';
  }
  return out;
}

const isRtlScript = (lang: string) => ['ar', 'fa', 'ur', 'he'].includes(lang);

// ───────────────────────── option values ─────────────────────────

const EXTRA_OPTION_ALIASES: Record<string, Record<string, string[]>> = {
  pos: {
    noun: ['n', 'nm', 'nf', 'n m', 'n f', 's', 'sm', 'sf', 'subst', 'substantif', 'nom masculin', 'nom féminin', 'إ', 'ا'],
    verb: ['v', 'vt', 'vi', 'vb', 'vtr', 'vpr', 'verbe transitif', 'verbe intransitif', 'ف'],
    adj: ['a', 'adj', 'adjective', 'ص', 'نعت'],
    adv: ['adv', 'adverb', 'ظ'],
    prep: ['prep', 'prép', 'preposition', 'حرف جر'],
    pron: ['pron'],
    conj: ['conj'],
    proper: ['np', 'nom propre', 'proper noun', 'علم'],
    phrase: ['loc', 'expr', 'expression', 'locution', 'تعبير'],
  },
  gender: { m: ['m', 'masc', 'masculin', 'masculine', 'مذ', 'م'], f: ['f', 'fém', 'fem', 'féminin', 'feminine', 'مؤ', 'مؤنث'], mf: ['mf', 'm f', 'epicene', 'épicène'] },
  number: { sg: ['sg', 'sing', 'singular', 'singulier'], du: ['du', 'duel', 'dual'], pl: ['pl', 'plur', 'plural', 'pluriel', 'ج'], coll: ['coll', 'collective', 'collectif'] },
};

/** For every select field: normalised label/code → option code. */
export function optionAliases(fields: FieldDef[]): Record<string, Map<string, string>> {
  const out: Record<string, Map<string, string>> = {};
  for (const f of fields) {
    if (f.type !== 'select' && f.type !== 'multiselect') continue;
    const m = new Map<string, string>();
    const add = (label: string, code: string) => { const k = keyText(label); if (k && !m.has(k)) m.set(k, code); };
    for (const code of f.options) {
      add(code, code);
      for (const lang of ['ar', 'fr', 'en'] as const) {
        const l = CONTENT_STRINGS[lang].options[f.key]?.[code];
        if (l) add(l, code);
      }
      for (const a of EXTRA_OPTION_ALIASES[f.key]?.[code] ?? []) add(a, code);
    }
    out[f.key] = m;
  }
  return out;
}

const STATUS_ALIASES: Record<EntryStatus, string[]> = {
  draft: ['draft', 'brouillon', 'مسودة', 'new', 'nouveau', 'جديد'],
  review: ['review', 'in review', 'révision', 'revision', 'à revoir', 'a revoir', 'مراجعة', 'قيد المراجعة'],
  approved: ['approved', 'validé', 'valide', 'approuvé', 'final', 'done', 'معتمد', 'نهائي', 'مراجع'],
};
const STATUS_MAP = new Map<string, EntryStatus>(ENTRY_STATUSES.flatMap((s) => STATUS_ALIASES[s].map((a) => [keyText(a), s] as [string, EntryStatus])));

const TRUE_WORDS = new Set(['1', 'yes', 'y', 'true', 'oui', 'vrai', 'x', '✓', '✔', 'نعم', 'صح']);
const FALSE_WORDS = new Set(['0', 'no', 'n', 'false', 'non', 'faux', 'لا', 'خطأ']);

// ───────────────────────── splitting ─────────────────────────

const NUMBERED = /(?:^|\s)(?:[0-9]+|[٠-٩]+|[①-⑳])\s*[.)\-–]?\s+(?=\S)/g;

/** Split a cell into sense parts. */
export function splitSenses(text: string, mode: SenseSplit): string[] {
  const t = text.trim();
  if (!t) return [];
  if (mode === 'semicolon') return t.split(/\s*[;؛]\s*/).map((s) => s.trim()).filter(Boolean);
  if (mode === 'numbers') {
    const starts = [...t.matchAll(NUMBERED)].map((m) => ({ i: m.index!, len: m[0].length }));
    // Only when the cell starts with a number and there are at least two of them.
    if (starts.length >= 2 && starts[0].i === 0) {
      return starts.map((s, k) => t.slice(s.i + s.len, starts[k + 1]?.i ?? t.length).trim()).filter(Boolean);
    }
  }
  return [t];
}

/** Homonym number written after the headword: «عين ٢», "bank (1)", "bank¹". */
function splitHomonym(hw: string): { headword: string; homonym: number | null } {
  const sup = hw.match(/^(.*?)\s*([¹²³⁴⁵⁶⁷⁸⁹])$/);
  if (sup) return { headword: sup[1], homonym: '¹²³⁴⁵⁶⁷⁸⁹'.indexOf(sup[2]) + 1 };
  const m = hw.match(/^(.*\S)\s+\(?([1-9]|[١-٩])\)?$/);
  if (m) return { headword: m[1], homonym: m[2] >= '١' ? m[2].charCodeAt(0) - 0x660 : Number(m[2]) };
  return { headword: hw, homonym: null };
}

const listSplit = (s: string) => s.split(/\s*[,;،؛]\s*/).map((x) => x.trim()).filter(Boolean);

// ───────────────────────── conversion ─────────────────────────

/** The non-empty texts of a sense, keyed by language ('' = definition). */
function senseTexts(s: Sense): Map<string, string> {
  const m = new Map<string, string>();
  if (s.definition.trim()) m.set('', s.definition.trim());
  for (const t of s.translations) if (t.text.trim() && !m.has(t.lang)) m.set(t.lang, t.text.trim());
  return m;
}

/**
 * Two senses are the same meaning when they share at least one text and no language disagrees:
 * «étudier» and «étudier / to study» are one sense (the English is filled in), «livre» and «écrit» are two.
 */
function compatible(a: Sense, b: Sense): boolean {
  const ta = senseTexts(a), tb = senseTexts(b);
  let shared = 0;
  for (const [k, v] of tb) {
    const w = ta.get(k);
    if (w === undefined) continue;
    if (w !== v) return false;
    shared++;
  }
  return shared > 0;
}

/** Fill the empty parts of `base` from `add` (a compatible sense). */
function fillSense(base: Sense, add: Sense): Sense {
  const translations = base.translations.map((t) => t.text.trim() ? t : { ...t, text: add.translations.find((x) => x.lang === t.lang && x.text.trim())?.text ?? t.text });
  for (const t of add.translations) if (t.text.trim() && !translations.some((x) => x.lang === t.lang)) translations.push(t);
  const exKey = (e: Sense['examples'][number]) => JSON.stringify(Object.entries(e.texts).filter(([, v]) => v.trim()).sort());
  const ex = new Set(base.examples.map(exKey));
  return {
    ...base,
    definition: base.definition.trim() ? base.definition : add.definition,
    translations,
    examples: [...base.examples, ...add.examples.filter((e) => !ex.has(exKey(e)))],
    fields: { ...add.fields, ...Object.fromEntries(Object.entries(base.fields).filter(([, v]) => v !== '' && v != null)) },
  };
}

/** Merge `add` into `base`: matching senses completed, new senses appended, empty fields filled. */
export function mergeEntry(base: EntryDoc, add: EntryDoc): EntryDoc {
  const empty = (s: Sense) => !s.definition.trim() && s.translations.every((t) => !t.text.trim()) && !s.examples.length;
  const senses = [...base.senses.filter((s) => !empty(s))];
  for (const s of add.senses) {
    if (empty(s)) continue;
    const i = senses.findIndex((x) => compatible(x, s));
    if (i >= 0) senses[i] = fillSense(senses[i], s); else senses.push(s);
  }
  const fields = { ...add.fields, ...Object.fromEntries(Object.entries(base.fields).filter(([, v]) => v !== '' && v != null)) };
  const fn = new Set(base.footnotes.map((f) => f.text.trim()));
  const rel = new Set(base.relations.map((r) => `${r.type}:${keyText(r.toText)}`));
  return {
    ...base,
    root: base.root || add.root,
    sortAs: base.sortAs || add.sortAs,
    fields,
    senses: senses.length ? senses : base.senses,
    footnotes: [...base.footnotes, ...add.footnotes.filter((f) => !fn.has(f.text.trim()))],
    relations: [...base.relations, ...add.relations.filter((r) => !rel.has(`${r.type}:${keyText(r.toText)}`))],
  };
}

export function convertGrid(rows: string[][], mapping: Target[], options: ImportOptions, ctx: ImportContext): ImportResult {
  const issues: ImportIssue[] = [];
  // Project target languages plus any other language a column is mapped to.
  const targets = [...new Set([...targetLanguages(ctx.settings), ...mapping.filter((t) => t.startsWith('tr:')).map((t) => t.slice(3))])];
  const fieldByKey = new Map(ctx.fields.map((f) => [f.key, f]));
  const aliases = optionAliases(ctx.fields);
  const newOptions: Record<string, string[]> = {};
  const first = options.headerRow ? 1 : 0;
  const col = (t: Target) => mapping.indexOf(t);
  const cols = (pred: (t: Target) => boolean) => mapping.map((t, i) => (pred(t) ? i : -1)).filter((i) => i >= 0);
  const hwCol = col('headword');
  const trCols = cols((t) => t.startsWith('tr:'));
  const exCols = cols((t) => t.startsWith('ex:'));
  const fieldCols = cols((t) => t.startsWith('field:'));
  const relCols = cols((t) => t.startsWith('rel:'));
  const defCol = col('definition');
  let rowCount = 0;

  const warn = (row: number, code: IssueCode, detail: string, column?: number, level: 'error' | 'warning' = 'warning') =>
    issues.push({ row, level, code, column, detail });

  /** Field value → stored value (codes for selects), with warnings. */
  const fieldValue = (f: FieldDef, raw: string, row: number, c: number): string => {
    const v = raw.trim();
    if (!v) return '';
    if (f.type === 'select' || f.type === 'multiselect') {
      const parts = f.type === 'multiselect' ? listSplit(v) : [v];
      const codes = parts.map((p) => {
        const code = aliases[f.key]?.get(keyText(p));
        if (code) return code;
        if (!(newOptions[f.key] ??= []).includes(p)) newOptions[f.key].push(p);
        warn(row, 'unknownOption', p, c);
        return p;
      });
      return f.type === 'multiselect' ? JSON.stringify(codes) : codes[0];
    }
    if (f.type === 'number') {
      const n = Number(v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(',', '.'));
      if (!Number.isFinite(n)) { warn(row, 'badNumber', v, c); return ''; }
      return String(n);
    }
    if (f.type === 'bool') {
      const k = keyText(v);
      if (TRUE_WORDS.has(k)) return 'true';
      if (FALSE_WORDS.has(k)) return 'false';
      warn(row, 'badNumber', v, c);
      return '';
    }
    return v;
  };

  /** Senses of one row. */
  const rowSenses = (r: string[], row: number): { senses: Sense[]; entryFields: Record<string, string> } => {
    const parts = new Map<number, string[]>();
    for (const c of [...trCols, ...(defCol >= 0 ? [defCol] : [])]) parts.set(c, splitSenses(r[c] ?? '', options.senseSplit));
    const n = Math.max(1, ...[...parts.values()].map((p) => p.length));
    const senses: Sense[] = Array.from({ length: n }, (_, i) => ({
      id: newId(),
      definition: defCol >= 0 ? parts.get(defCol)![i] ?? '' : '',
      translations: targets.map((lang) => {
        const c = mapping.indexOf(`tr:${lang}`);
        return { id: newId(), lang, text: c >= 0 ? parts.get(c)![i] ?? '' : '' };
      }),
      examples: [],
      fields: {},
    }));
    // Examples: the cells of one row form one example (one text per language).
    const texts: Record<string, string> = {};
    for (const c of exCols) {
      const v = (r[c] ?? '').trim();
      if (v) texts[mapping[c].slice(3)] = texts[mapping[c].slice(3)] ? `${texts[mapping[c].slice(3)]} ${v}` : v;
    }
    if (Object.keys(texts).length) senses[0].examples.push({ id: newId(), texts } as Example);
    const entryFields: Record<string, string> = {};
    for (const c of fieldCols) {
      const f = fieldByKey.get(mapping[c].slice(6));
      if (!f) continue;
      const v = fieldValue(f, r[c] ?? '', row, c);
      if (!v) continue;
      if (f.level === 'sense') senses[0].fields[f.key] = v;
      else entryFields[f.key] = v;
    }
    return { senses, entryFields };
  };

  const drafts: DraftEntry[] = [];
  let current: DraftEntry | null = null;

  for (let i = first; i < rows.length; i++) {
    const r = rows[i];
    const row = i + 1;
    if (!r.some((c) => c.trim())) { current = null; continue; } // a blank row ends the entry
    rowCount++;
    const rawHw = hwCol >= 0 ? (r[hwCol] ?? '').trim() : '';
    if (!rawHw) {
      if (options.continuation && current) {
        const { senses, entryFields } = rowSenses(r, row);
        const keep = senses.filter((s) => s.definition || s.translations.some((t) => t.text) || s.examples.length);
        current.doc.senses.push(...keep);
        for (const [k, v] of Object.entries(entryFields)) if (!current.doc.fields[k]) current.doc.fields[k] = v;
        if (!keep.length && senses[0].examples.length) current.doc.senses.at(-1)!.examples.push(...senses[0].examples);
        current.rows.push(row);
        continue;
      }
      warn(row, 'noHeadword', r.filter(Boolean).join(' · ').slice(0, 80), hwCol, 'error');
      continue;
    }
    const hp = splitHomonym(rawHw);
    const homCol = col('homonym');
    const homRaw = homCol >= 0 ? (r[homCol] ?? '').trim() : '';
    const homonym = homRaw ? Number(homRaw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))) || null : hp.homonym;
    if (homRaw && homonym === null) warn(row, 'badNumber', homRaw, homCol);

    let status = options.status;
    const stCol = col('status');
    if (stCol >= 0 && (r[stCol] ?? '').trim()) {
      const s = STATUS_MAP.get(keyText(r[stCol]));
      if (s) status = s; else warn(row, 'badStatus', r[stCol], stCol);
    }
    const rootCol = col('root');
    const root = rootCol >= 0 ? (r[rootCol] ?? '').trim() : '';
    if (root && !isValidRoot(root)) warn(row, 'badRoot', root, rootCol);

    const { senses, entryFields } = rowSenses(r, row);
    const doc: EntryDoc = {
      id: newId(), headword: hp.headword, sortAs: col('sortAs') >= 0 ? (r[col('sortAs')] ?? '').trim() : '', root,
      homonymNo: homonym, status, aiFlag: false, fields: entryFields, senses,
      relations: relCols.flatMap((c) => listSplit(r[c] ?? '').map((toText) => ({ id: newId(), type: mapping[c].slice(4) as RelationType, toEntryId: null, toText }))),
      footnotes: cols((t) => t === 'footnote').map((c) => (r[c] ?? '').trim()).filter(Boolean).map((text) => ({ id: newId(), text })),
      images: [],
    };
    current = { doc, rows: [row], dupOf: null, dupKind: null };
    drafts.push(current);
  }

  // Duplicates inside the file
  const kept: DraftEntry[] = [];
  const byPlain = new Map<string, DraftEntry[]>();
  let mergedInFile = 0, skippedInFile = 0;
  for (const d of drafts) {
    const plain = searchNormalize(d.doc.headword);
    const prev = (byPlain.get(plain) ?? []).find((p) => (p.doc.homonymNo ?? 0) === (d.doc.homonymNo ?? 0) && sameHeadword(p.doc.headword, d.doc.headword));
    if (prev && d.doc.homonymNo === null) {
      warn(d.rows[0], 'duplicateInFile', `${d.doc.headword} = ${prev.doc.headword} (${prev.rows[0]})`, hwCol);
      if (options.duplicates === 'merge') { prev.doc = mergeEntry(prev.doc, d.doc); prev.rows.push(...d.rows); mergedInFile++; continue; }
      if (options.duplicates === 'skip') { skippedInFile++; continue; }
      if (options.duplicates === 'replace') { prev.doc = { ...d.doc, id: prev.doc.id }; prev.rows.push(...d.rows); mergedInFile++; continue; }
      if (options.duplicates === 'homonym') {
        const group = (byPlain.get(plain) ?? []).filter((p) => sameHeadword(p.doc.headword, d.doc.headword));
        group.forEach((p, k) => { p.doc.homonymNo ??= k + 1; });
        d.doc.homonymNo = Math.max(...group.map((p) => p.doc.homonymNo ?? 0)) + 1;
      }
    }
    byPlain.set(plain, [...(byPlain.get(plain) ?? []), d]);
    kept.push(d);
  }

  // Duplicates in the project
  const existingByPlain = new Map<string, ImportContext['existing']>();
  for (const e of ctx.existing) {
    const k = searchNormalize(e.headword);
    existingByPlain.set(k, [...(existingByPlain.get(k) ?? []), e]);
  }
  let inProject = 0;
  for (const d of kept) {
    const cands = existingByPlain.get(searchNormalize(d.doc.headword)) ?? [];
    for (const e of cands) {
      if (d.doc.homonymNo !== null && e.homonymNo !== null && d.doc.homonymNo !== e.homonymNo) continue;
      const kind = sameHeadword(e.headword, d.doc.headword);
      if (!kind) continue;
      d.dupOf = e.id; d.dupKind = kind; inProject++;
      warn(d.rows[0], 'duplicateInProject', e.headword, hwCol);
      break;
    }
  }

  // Cross-references: to entries of this import or of the project
  const resolve = (text: string): string | null => {
    const k = searchNormalize(text);
    const inFile = (byPlain.get(k) ?? []).find((p) => sameHeadword(p.doc.headword, text));
    if (inFile && kept.includes(inFile)) return inFile.dupOf && options.duplicates !== 'add' && options.duplicates !== 'homonym' ? inFile.dupOf : inFile.doc.id;
    const ex = (existingByPlain.get(k) ?? []).find((e) => sameHeadword(e.headword, text));
    return ex?.id ?? null;
  };
  for (const d of kept) {
    for (const rel of d.doc.relations) {
      rel.toEntryId = resolve(rel.toText);
      if (!rel.toEntryId) warn(d.rows[0], 'unresolvedRelation', rel.toText);
    }
    for (const lang of targets) {
      if (mapping.includes(`tr:${lang}`) && d.doc.senses.some((s) => !s.translations.find((t) => t.lang === lang)?.text.trim())) {
        warn(d.rows[0], 'missingTranslation', lang, mapping.indexOf(`tr:${lang}`));
      }
    }
  }

  issues.sort((a, b) => a.row - b.row);
  return {
    drafts: kept, issues, newOptions,
    stats: {
      rows: rowCount, entries: kept.length, senses: kept.reduce((n, d) => n + d.doc.senses.length, 0),
      mergedInFile, skippedInFile, inProject,
      errors: issues.filter((x) => x.level === 'error').length, warnings: issues.filter((x) => x.level === 'warning').length,
    },
  };
}

// ───────────────────────── commit (main process) ─────────────────────────

/** One entry before and after a change (null = did not exist / deleted). */
export interface EntryChange { entryId: string; before: EntryDoc | null; after: EntryDoc | null }

export interface CommitRequest {
  drafts: DraftEntry[];
  policy: DupPolicy;
  newOptions: Record<string, string[]>;
  newLanguages: string[];
}

export interface CommitResult {
  changes: EntryChange[];
  added: number;
  merged: number;
  replaced: number;
  skipped: number;
}

/** Target languages the mapping adds to the project. */
export function newLanguages(mapping: Target[], settings: ProjectSettings): string[] {
  const have = new Set(settings.languages.map((l) => l.code));
  return [...new Set(mapping.filter((t) => t.startsWith('tr:') || t.startsWith('ex:')).map((t) => t.slice(3)))].filter((l) => !have.has(l));
}

/** Column letters for the mapping screen: 0 → A, 26 → AA. */
export function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export const RELATION_TARGETS = RELATION_TYPES.map((t) => `rel:${t}`);
