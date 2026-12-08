/**
 * AI tasks: what is asked of the model for one entry, the JSON schema its answer
 * must follow, and how that answer becomes a list of reviewable changes.
 *
 * Nothing here writes to the dictionary. A model answer is turned into
 * `Change`s (path, before, after); the user accepts, edits or rejects each one,
 * and only the accepted ones are applied with `applyChanges`, which also sets
 * the entry's AI flag so it stays marked until a person reviews it.
 *
 * Paths address one value of an entry:
 *   headword · root · field:<key>              entry level
 *   s<i>.def · s<i>.tr:<lang> · s<i>.ex<j>:<lang>  sense i (0-based), example j
 *   s<i>.ex+                                    a new example (after = JSON {lang: text})
 *   rel+:<type>                                 a new synonym / antonym (after = text)
 */
import { ffAiNotes, ffScript } from '../lang/fulfulde';
import { emptySense, newId, sourceLanguage, targetLanguages, type EntryDoc, type FieldDef, type ProjectSettings, type RelationType } from '../types';

export type AiTask = 'translate' | 'examples' | 'synonyms' | 'morphology' | 'pronunciation' | 'definition' | 'diacritize' | 'review';
export const AI_TASKS: AiTask[] = ['translate', 'definition', 'examples', 'synonyms', 'morphology', 'pronunciation', 'diacritize', 'review'];

export interface Change {
  path: string;
  before: string;
  after: string;
  /** Why (review) or a remark from the model. */
  note?: string;
}

export interface Proposal {
  task: AiTask;
  changes: Change[];
  /** Remarks that are not changes (review findings without a fix, dropped answers). */
  notes: string[];
}

export interface AiContext {
  settings: ProjectSettings;
  fields: FieldDef[];
  /** Target languages to fill (translate); default: all target languages. */
  langs?: string[];
  /** Replace values that are already filled in (translate, definition, pronunciation, morphology). */
  overwrite?: boolean;
}

export interface AiRequest {
  task: AiTask;
  system: string;
  user: string;
  /** JSON schema of the answer (strict: every property required, no extras). */
  schema: Record<string, unknown>;
}

// ───────────────────────── helpers ─────────────────────────

const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
export const stripMarks = (s: string) => s.replace(MARKS, '');

export function languageName(code: string): string {
  const ff = ffScript(code);
  if (ff) return ff === 'Adlm' ? 'Fula in Adlam script' : ff === 'Arab' ? 'Fula in Ajami (Arabic script)' : 'Fula (Fulfulde / Pular)';
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items: unknown) => ({ type: 'array', items });
const str = { type: 'string' };
const int = { type: 'integer' };
const langText = obj({ lang: str, text: str });

/** The entry as the model sees it: numbered senses and examples, translations by language. */
export function entryForPrompt(doc: EntryDoc, fields: FieldDef[]): Record<string, unknown> {
  const visible = new Set(fields.filter((f) => f.visible).map((f) => f.key));
  const pick = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([k, v]) => v && visible.has(k)));
  return {
    headword: doc.headword,
    ...(doc.root ? { root: doc.root } : {}),
    ...(Object.keys(pick(doc.fields)).length ? { fields: pick(doc.fields) } : {}),
    senses: doc.senses.map((s, i) => ({
      sense: i + 1,
      ...(s.definition ? { definition: s.definition } : {}),
      translations: Object.fromEntries(s.translations.filter((t) => t.text.trim()).map((t) => [t.lang, t.text])),
      ...(s.examples.length ? { examples: s.examples.map((e, j) => ({ example: j + 1, texts: e.texts })) } : {}),
      ...(Object.keys(pick(s.fields)).length ? { fields: pick(s.fields) } : {}),
    })),
    ...(doc.relations.length ? { relations: doc.relations.map((r) => ({ type: r.type, to: r.toText })) } : {}),
  };
}

// ───────────────────────── requests ─────────────────────────

const INSTRUCTIONS: Record<AiTask, (c: { src: string; tgt: string[]; doc: EntryDoc; ctx: AiContext }) => string> = {
  translate: ({ tgt, ctx }) => `Translate the headword into ${tgt.map(languageName).join(', ')}.
Give one translation per sense and language, as a dictionary would print it: the equivalent word or short phrase, several close equivalents separated by commas, no full sentences.
If the entry has no meaningful senses yet, propose its main senses (numbered from 1), one translation set per sense.
${ctx.overwrite ? 'You may improve existing translations.' : 'Only fill translations that are missing; leave existing ones out of the answer.'}`,
  definition: ({ src, ctx }) => `Write a short dictionary definition in ${languageName(src)} for each sense (one line, no example, do not repeat the headword).
${ctx.overwrite ? '' : 'Only for senses that have no definition yet.'}`,
  examples: ({ src, tgt }) => `Write one natural, contextual usage example for each sense, in ${languageName(src)}, with its translation in ${tgt.map(languageName).join(', ')}.
Fully vocalise Arabic only where needed for reading. Keep examples short (under 12 words). Do not repeat existing examples.`,
  synonyms: ({ src }) => `List common synonyms and antonyms of the headword in ${languageName(src)}, as headwords (lemma form). At most 6 of each; leave a list empty if there is none. Do not repeat the existing relations.`,
  morphology: ({ src, ctx }) => `Give the morphology of the headword: ${src === 'ar' ? 'its Arabic root as space-separated radicals (e.g. «ك ت ب»), its pattern (وزن) written with ف ع ل (e.g. «فِعَال»)' : 'its stem or base form as "root" and its derivational pattern as "pattern"'}, and its part of speech as one of these codes: ${ctx.fields.find((f) => f.key === 'pos')?.options.join(', ') || 'noun, verb, adj'}.
Use an empty string for anything that does not apply.`,
  pronunciation: ({ src }) => `Give the pronunciation of the headword in IPA (${languageName(src)} pronunciation), without slashes or brackets.`,
  diacritize: () => `Add full Arabic diacritics (tashkīl) to the Arabic text of this entry: the headword, the definitions and the Arabic examples.
Never change, add or remove letters: only add or correct diacritics. Return every text, even if unchanged.`,
  review: ({ src, tgt }) => `Review this ${languageName(src)}–${tgt.map(languageName).join('/')} dictionary entry like an experienced editor.
Report spelling mistakes, inaccurate or misleading translations, examples that do not illustrate the sense, and inconsistent wording or formatting.
For each problem give the path of the value (headword, root, s1.def, s1.tr:fr, s2.ex1:ar… with senses and examples numbered from 1), the problem in one sentence, and the corrected value (empty if there is no single correct replacement).
Report nothing if the entry is fine.`,
};

const SCHEMAS: Record<AiTask, Record<string, unknown>> = {
  translate: obj({ senses: arr(obj({ sense: int, translations: arr(langText) })) }),
  definition: obj({ senses: arr(obj({ sense: int, definition: str })) }),
  examples: obj({ examples: arr(obj({ sense: int, texts: arr(langText) })) }),
  synonyms: obj({ synonyms: arr(str), antonyms: arr(str) }),
  morphology: obj({ root: str, pattern: str, pos: str }),
  pronunciation: obj({ ipa: str }),
  diacritize: obj({ headword: str, definitions: arr(obj({ sense: int, text: str })), examples: arr(obj({ sense: int, example: int, text: str })) }),
  review: obj({ issues: arr(obj({ path: str, problem: str, suggestion: str })) }),
};

export function buildRequest(task: AiTask, doc: EntryDoc, ctx: AiContext): AiRequest {
  const src = sourceLanguage(ctx.settings);
  const tgt = ctx.langs?.length ? ctx.langs : targetLanguages(ctx.settings);
  const title = ctx.settings.title ? ` titled «${ctx.settings.title}»` : '';
  const system = `You are an expert lexicographer helping to write a ${[src, ...targetLanguages(ctx.settings)].map(languageName).join('–')} dictionary${title}.
Headwords are in ${languageName(src)}. Answer only with JSON that follows the given schema. Be accurate and concise; when unsure, leave a value empty rather than guess.
Your answer is a suggestion that the author reviews before anything is written to the dictionary.${
    ffAiNotes([src, ...targetLanguages(ctx.settings)]).map((n) => `\n${n}`).join('')}`;
  const user = `${INSTRUCTIONS[task]({ src, tgt, doc, ctx })}

Entry:
${JSON.stringify(entryForPrompt(doc, ctx.fields), null, 1)}`;
  return { task, system, user, schema: SCHEMAS[task] };
}

// ───────────────────────── reading values ─────────────────────────

const SENSE_RE = /^s(\d+)\.(def|tr:([\w-]+)|ex(\d+):([\w-]+)|ex\+)$/;

/** Current value at a path ('' when absent). */
export function getPath(doc: EntryDoc, path: string): string {
  if (path === 'headword') return doc.headword;
  if (path === 'root') return doc.root;
  if (path.startsWith('field:')) return doc.fields[path.slice(6)] ?? '';
  const m = SENSE_RE.exec(path);
  if (!m) return '';
  const s = doc.senses[Number(m[1])];
  if (!s) return '';
  if (m[2] === 'def') return s.definition;
  if (m[3]) return s.translations.find((t) => t.lang === m[3])?.text ?? '';
  if (m[4]) return s.examples[Number(m[4])]?.texts[m[5]] ?? '';
  return '';
}

/** A 1-based path from the model (s1.tr:fr, s2.ex1:ar) to an internal 0-based one; null if invalid. */
export function fromModelPath(p: string): string | null {
  p = p.trim();
  if (p === 'headword' || p === 'root' || /^field:[\w-]+$/.test(p)) return p;
  const m = /^s(\d+)\.(def|tr:[\w-]+|ex(\d+):([\w-]+))$/.exec(p);
  if (!m || Number(m[1]) < 1) return null;
  if (m[3]) return Number(m[3]) < 1 ? null : `s${Number(m[1]) - 1}.ex${Number(m[3]) - 1}:${m[4]}`;
  return `s${Number(m[1]) - 1}.${m[2]}`;
}

// ───────────────────────── answers → changes ─────────────────────────

const clean = (s: unknown) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const MAX_SENSES = 20;

/**
 * Turn a model answer into changes against `doc`. Defensive: anything that does not
 * fit the entry (unknown language, sense out of range, letters changed by «diacritize»…)
 * is dropped and mentioned in `notes`.
 */
export function toProposal(task: AiTask, answer: unknown, doc: EntryDoc, ctx: AiContext): Proposal {
  const a = record(answer);
  const changes: Change[] = [];
  const notes: string[] = [];
  const src = sourceLanguage(ctx.settings);
  const allTargets = targetLanguages(ctx.settings);
  const tgt = ctx.langs?.length ? ctx.langs : allTargets;
  const add = (path: string, after: string, note?: string) => {
    const before = getPath(doc, path);
    if (!after || after === before) return;
    if (before && !ctx.overwrite && task !== 'review' && task !== 'diacritize') return;
    if (changes.some((c) => c.path === path)) return;
    changes.push({ path, before, after, ...(note ? { note } : {}) });
  };
  const senseIndex = (n: unknown, allowNew: boolean): number | null => {
    const i = Number(n) - 1;
    if (!Number.isInteger(i) || i < 0 || i >= (allowNew ? MAX_SENSES : doc.senses.length)) return null;
    return i;
  };

  switch (task) {
    case 'translate':
      for (const s of list(a.senses)) {
        const i = senseIndex(record(s).sense, true);
        if (i === null) continue;
        for (const t of list(record(s).translations)) {
          const lang = clean(record(t).lang).toLowerCase();
          if (!tgt.includes(lang)) continue;
          add(`s${i}.tr:${lang}`, clean(record(t).text));
        }
      }
      break;
    case 'definition':
      for (const s of list(a.senses)) {
        const i = senseIndex(record(s).sense, false);
        if (i !== null) add(`s${i}.def`, clean(record(s).definition));
      }
      break;
    case 'examples':
      for (const e of list(a.examples)) {
        const i = senseIndex(record(e).sense, false);
        if (i === null) continue;
        const texts: Record<string, string> = {};
        for (const t of list(record(e).texts)) {
          const lang = clean(record(t).lang).toLowerCase();
          const text = clean(record(t).text);
          if ((lang === src || allTargets.includes(lang)) && text) texts[lang] = text;
        }
        if (!texts[src]) continue;
        const dup = doc.senses[i].examples.some((x) => stripMarks(x.texts[src] ?? '') === stripMarks(texts[src]));
        if (dup) continue;
        changes.push({ path: `s${i}.ex+`, before: '', after: JSON.stringify(texts) });
      }
      break;
    case 'synonyms': {
      const have = new Set(doc.relations.map((r) => `${r.type}:${stripMarks(r.toText)}`));
      for (const [key, type] of [['synonyms', 'synonym'], ['antonyms', 'antonym']] as const) {
        const seen = new Set<string>();
        for (const w of list(a[key]).slice(0, 8)) {
          const text = clean(w);
          const k = stripMarks(text);
          if (!text || k === stripMarks(doc.headword) || have.has(`${type}:${k}`) || seen.has(k)) continue;
          seen.add(k);
          changes.push({ path: `rel+:${type}`, before: '', after: text });
        }
      }
      break;
    }
    case 'morphology': {
      const root = clean(a.root);
      if (root) add('root', src === 'ar' ? root.replace(/[\s\-–،,]+/g, ' ').trim() : root);
      if (ctx.fields.some((f) => f.key === 'pattern')) add('field:pattern', clean(a.pattern));
      const pos = ctx.fields.find((f) => f.key === 'pos');
      const code = clean(a.pos).toLowerCase();
      if (pos && code) {
        if (pos.options.includes(code)) add('field:pos', code);
        else notes.push(`pos: ${code}`);
      }
      break;
    }
    case 'pronunciation':
      if (ctx.fields.some((f) => f.key === 'ipa')) add('field:ipa', clean(a.ipa).replace(/^[/[]|[/\]]$/g, ''));
      break;
    case 'diacritize': {
      const same = (path: string, text: string) => {
        const before = getPath(doc, path);
        if (!before || !text) return;
        if (stripMarks(text).replace(/\s+/g, ' ') !== stripMarks(before).replace(/\s+/g, ' ')) {
          notes.push(`${path}: letters changed — ignored («${text}»)`);
          return;
        }
        add(path, text);
      };
      if (src === 'ar') same('headword', clean(a.headword));
      for (const d of list(a.definitions)) {
        const i = senseIndex(record(d).sense, false);
        if (i !== null && src === 'ar') same(`s${i}.def`, clean(record(d).text));
      }
      for (const e of list(a.examples)) {
        const i = senseIndex(record(e).sense, false);
        const j = Number(record(e).example) - 1;
        if (i === null || !doc.senses[i].examples[j]) continue;
        same(`s${i}.ex${j}:ar`, clean(record(e).text));
      }
      break;
    }
    case 'review':
      for (const it of list(a.issues)) {
        const problem = clean(record(it).problem);
        const path = fromModelPath(clean(record(it).path));
        const suggestion = clean(record(it).suggestion);
        if (!problem) continue;
        if (path && suggestion && getPath(doc, path) && suggestion !== getPath(doc, path)) add(path, suggestion, problem);
        else notes.push(path ? `${clean(record(it).path)}: ${problem}` : problem);
      }
      break;
  }
  return { task, changes, notes };
}

// ───────────────────────── applying ─────────────────────────

/** Apply accepted changes; the result carries the AI flag. Unknown paths are ignored. */
export function applyChanges(doc: EntryDoc, changes: Change[], settings: ProjectSettings): EntryDoc {
  const next: EntryDoc = structuredClone(doc);
  const tl = targetLanguages(settings);
  const sense = (i: number) => {
    while (next.senses.length <= i) next.senses.push(emptySense(tl));
    return next.senses[i];
  };
  for (const c of changes) {
    if (c.path === 'headword') { if (c.after.trim()) next.headword = c.after; continue; }
    if (c.path === 'root') { next.root = c.after; continue; }
    if (c.path.startsWith('field:')) { next.fields[c.path.slice(6)] = c.after; continue; }
    if (c.path.startsWith('rel+:')) {
      next.relations.push({ id: newId(), type: c.path.slice(5) as RelationType, toEntryId: null, toText: c.after });
      continue;
    }
    const m = SENSE_RE.exec(c.path);
    if (!m) continue;
    const s = sense(Number(m[1]));
    if (m[2] === 'def') s.definition = c.after;
    else if (m[3]) {
      const t = s.translations.find((x) => x.lang === m[3]);
      if (t) t.text = c.after; else s.translations.push({ id: newId(), lang: m[3], text: c.after });
    } else if (m[4]) {
      const ex = s.examples[Number(m[4])];
      if (ex) ex.texts = { ...ex.texts, [m[5]]: c.after };
    } else if (m[2] === 'ex+') {
      try {
        const texts = JSON.parse(c.after) as Record<string, string>;
        if (texts && typeof texts === 'object') s.examples.push({ id: newId(), texts });
      } catch { /* not JSON: skip */ }
    }
  }
  next.aiFlag = true;
  return next;
}

/**
 * Whether a task has anything to do for this entry; a batch skips the others
 * (no request is sent, so nothing is spent on entries that are already complete).
 */
export function needsTask(task: AiTask, doc: EntryDoc, ctx: AiContext): boolean {
  const tgt = ctx.langs?.length ? ctx.langs : targetLanguages(ctx.settings);
  const has = (key: string) => ctx.fields.some((f) => f.key === key);
  if (ctx.overwrite) return true;
  switch (task) {
    case 'translate': return doc.senses.length === 0 || doc.senses.some((s) => tgt.some((l) => !s.translations.find((t) => t.lang === l)?.text.trim()));
    case 'definition': return doc.senses.some((s) => !s.definition.trim());
    case 'examples': return doc.senses.some((s) => s.examples.length === 0);
    case 'morphology': return !doc.root.trim() || (has('pattern') && !doc.fields.pattern) || (has('pos') && !doc.fields.pos);
    case 'pronunciation': return has('ipa') && !doc.fields.ipa;
    case 'diacritize': return sourceLanguage(ctx.settings) === 'ar' && stripMarks(doc.headword) === doc.headword;
    default: return true;
  }
}
