/**
 * Adlam (𞤀𞤣𞤤𞤢𞤥), the alphabet created for Fulfulde/Pular — language tag «ff-Adlm».
 * Written right to left, with capital and small letters (U+1E900–1E95F).
 *
 * Dictionary order is the order of the alphabet, which is also the Unicode order
 * (CLDR ff-Adlm: index 𞤀–𞤛; 𞤾 𞤿 𞥀 𞥁 𞥂 𞥃 are extra letters for loanwords):
 *   𞤢 𞤣 𞤤 𞤥 𞤦 𞤧 𞤨 𞤩 𞤪 𞤫 𞤬 𞤭 𞤮 𞤯 𞤰 𞤱 𞤲 𞤳 𞤴 𞤵 𞤶 𞤷 𞤸 𞤹 𞤺 𞤻 𞤼 𞤽 (𞤾 𞤿 𞥀 𞥁 𞥂 𞥃)
 *    a d l m b s p ɓ r e f i o ɗ ƴ w n k y u j c h q g ɲ t ŋ (v x gb z kp sh)
 *
 * A long vowel is the vowel followed by a lengthener (𞥄 after alif, 𞥅 after
 * the other vowels) and a geminate consonant is the consonant followed by 𞥆;
 * they are sorted like the doubled letters of the Latin spelling (aa, kk), so a
 * word has the same place in both scripts' word order within the same alphabet.
 */
import { LEVEL_SEP, latinUnits } from './latin/collate';
import { ffStandardize } from './fulfulde';

const CAP = 0x1e900;
const SMALL = 0x1e922;
const COUNT = 34;
/** Latin spelling of each letter, in alphabet order. */
export const ADLAM_LATIN = ['a', 'd', 'l', 'm', 'b', 's', 'p', 'ɓ', 'r', 'e', 'f', 'i', 'o', 'ɗ', 'ƴ', 'w', 'n', 'k', 'y', 'u',
  'j', 'c', 'h', 'q', 'g', 'ɲ', 't', 'ŋ', 'v', 'x', 'gb', 'z', 'kp', 'sh'] as const;
/** Letters of Fulfulde itself (the rest are for loanwords). */
export const ADLAM_CORE = 28;

export const ALIF_LENGTHENER = '\u{1E944}';
export const VOWEL_LENGTHENER = '\u{1E945}';
export const GEMINATION_MARK = '\u{1E946}';
export const ADLAM_HAMZA = '\u{1E947}';
export const NASALIZATION_MARK = '\u{1E94B}';
export const ADLAM_DIGIT_ZERO = 0x1e950;
/** Punctuation used with Adlam (all in the Noto Sans Adlam font). */
export const ADLAM_PUNCT = { comma: '⹁', semicolon: '⁏', question: '؟', initialQuestion: '\u{1E95F}', initialExclamation: '\u{1E95E}' };

const VOWELS = new Set([0, 9, 11, 12, 19]); // a e i o u

export const hasAdlam = (s: string) => /[\u{1E900}-\u{1E95F}]/u.test(s);

/** Index in the alphabet (0–33) and case of an Adlam letter, or null. */
export function adlamLetter(ch: string): { index: number; capital: boolean } | null {
  const cp = ch.codePointAt(0) ?? 0;
  if (cp >= CAP && cp < CAP + COUNT) return { index: cp - CAP, capital: true };
  if (cp >= SMALL && cp < SMALL + COUNT) return { index: cp - SMALL, capital: false };
  return null;
}
export const adlamChar = (index: number, capital = false) => String.fromCodePoint((capital ? CAP : SMALL) + index);

const LATIN_INDEX = new Map<string, number>(ADLAM_LATIN.map((l, i) => [l, i]));
const isLengthener = (ch: string) => ch === ALIF_LENGTHENER || ch === VOWEL_LENGTHENER;
const isGemination = (ch: string) => ch === GEMINATION_MARK;
/** Secondary weight of the other Adlam marks (hamza, modifiers, nukta, nasalization). */
const MARK_WEIGHT: Record<string, number> = { '\u{1E947}': 2, '\u{1E948}': 3, '\u{1E949}': 4, '\u{1E94A}': 5, '\u{1E94B}': 6 };

// ───────────────────────── sorting ─────────────────────────

interface Unit { primary: string; secondary: number; tertiary: number }
const LETTER_BASE = 0x40;          // 0x40..0x61 : the 34 letters
const LATIN_INSIDE_BASE = 0x100;   // Latin letters inside an Adlam headword sort after Adlam

function adlamUnits(text: string): Unit[] {
  const units: Unit[] = [];
  for (const ch of text.normalize('NFC')) {
    const l = adlamLetter(ch);
    if (l) { units.push({ primary: String.fromCharCode(LETTER_BASE + l.index), secondary: 0, tertiary: l.capital ? 1 : 0 }); continue; }
    const last = units[units.length - 1];
    if (isLengthener(ch) || isGemination(ch)) {
      // a long vowel / geminate consonant sorts as the doubled letter
      if (last && last.primary !== ' ') units.push({ primary: last.primary, secondary: 1, tertiary: 0 });
      continue;
    }
    if (MARK_WEIGHT[ch] !== undefined) { if (last) last.secondary = Math.max(last.secondary, MARK_WEIGHT[ch]); continue; }
    const cp = ch.codePointAt(0)!;
    if (cp >= ADLAM_DIGIT_ZERO && cp <= ADLAM_DIGIT_ZERO + 9) { units.push({ primary: String(cp - ADLAM_DIGIT_ZERO), secondary: 0, tertiary: 0 }); continue; }
    if (/[0-9]/.test(ch)) { units.push({ primary: ch, secondary: 0, tertiary: 0 }); continue; }
    if (/\s/.test(ch)) { if (last && last.primary !== ' ') units.push({ primary: ' ', secondary: 0, tertiary: 0 }); continue; }
    for (const u of latinUnits(ch, LATIN_INSIDE_BASE)) if (u.primary) units.push(u);
  }
  while (units.length && units[units.length - 1].primary === ' ') units.pop();
  return units;
}

/** Sort key for an Adlam headword (same layout as the Latin and Arabic keys). */
export function adlamSortKey(s: string): string {
  const units = adlamUnits(s.trim());
  const w = (n: number) => String.fromCharCode(0x30 + n);
  return [units.map((u) => u.primary).join(''), units.map((u) => w(u.secondary)).join(''), units.map((u) => w(u.tertiary)).join(''), s].join(LEVEL_SEP);
}

/** Chapter of an Adlam headword: its first letter as a capital (𞤀, 𞤁…). */
export function adlamChapter(s: string): string {
  const u = adlamUnits(s.trim()).find((x) => { const c = x.primary.charCodeAt(0); return c >= LETTER_BASE && c < LETTER_BASE + COUNT; });
  return u ? adlamChar(u.primary.charCodeAt(0) - LETTER_BASE, true) : '#';
}

/** Search form: long vowels and geminates spelled out, other marks and case folded later by searchNormalize. */
export function adlamExpand(s: string): string {
  let out = '';
  let prev = '';
  for (const ch of s) {
    if ((isLengthener(ch) || isGemination(ch)) && adlamLetter(prev)) { out += adlamChar(adlamLetter(prev)!.index); continue; }
    out += ch;
    prev = ch;
  }
  return out;
}

// ───────────────────────── Latin ⇄ Adlam ─────────────────────────

const LATIN_PUNCT: Record<string, string> = { ',': ADLAM_PUNCT.comma, ';': ADLAM_PUNCT.semicolon, '?': ADLAM_PUNCT.question };
const ADLAM_PUNCT_LATIN: Record<string, string> = { [ADLAM_PUNCT.comma]: ',', [ADLAM_PUNCT.semicolon]: ';', [ADLAM_PUNCT.question]: '?', '،': ',' };

/**
 * Latin Fulfulde → Adlam. Letter by letter (mb, nd… stay two letters), with
 * aa → 𞤢𞥄, ee/ii/oo/uu → vowel + 𞥅, doubled consonants → consonant + 𞥆,
 * an apostrophe (glottal stop) after a letter → 𞥇, digits → Adlam digits,
 * «, ; ?» → «⹁ ⁏ ؟». Regional spellings are read as standard (ñ = ɲ, 'y = ƴ).
 * Characters with no Adlam equivalent are kept.
 */
export function latinToAdlam(text: string): string {
  const chars = [...ffStandardize(text)];
  let out = '';
  let prevIndex = -1;      // alphabet index of the previous letter written
  let prevDoubled = false; // the previous letter already got a lengthener / gemination mark
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const lower = ch.toLowerCase();
    const index = LATIN_INDEX.get(lower);
    if (index !== undefined) { // single letters only: gb, kp, sh are written letter by letter
      const idx = index;
      if (idx === prevIndex && !prevDoubled) {
        out += VOWELS.has(idx) ? (idx === 0 ? ALIF_LENGTHENER : VOWEL_LENGTHENER) : GEMINATION_MARK;
        prevDoubled = true;
        continue;
      }
      out += adlamChar(idx, ch !== lower);
      prevIndex = idx;
      prevDoubled = false;
      continue;
    }
    prevDoubled = false;
    if (/['’ʼ]/.test(ch) && prevIndex >= 0 && /\p{L}/u.test(chars[i + 1] ?? '')) { out += ADLAM_HAMZA; prevIndex = -1; continue; }
    prevIndex = -1;
    if (/[0-9]/.test(ch)) { out += String.fromCodePoint(ADLAM_DIGIT_ZERO + Number(ch)); continue; }
    out += LATIN_PUNCT[ch] ?? ch;
  }
  return out;
}

/** Adlam → Latin Fulfulde (the inverse of latinToAdlam). */
export function adlamToLatin(text: string): string {
  let out = '';
  let prev = '';
  for (const ch of text.normalize('NFC')) {
    const l = adlamLetter(ch);
    if (l) {
      const lat = ADLAM_LATIN[l.index];
      out += l.capital ? lat[0].toUpperCase() + lat.slice(1) : lat;
      prev = lat;
      continue;
    }
    if ((isLengthener(ch) || isGemination(ch)) && prev) { out += prev; prev = ''; continue; }
    prev = '';
    if (ch === ADLAM_HAMZA) { out += "'"; continue; }
    if (MARK_WEIGHT[ch] !== undefined || ch === ADLAM_PUNCT.initialQuestion || ch === ADLAM_PUNCT.initialExclamation) continue;
    const cp = ch.codePointAt(0)!;
    if (cp >= ADLAM_DIGIT_ZERO && cp <= ADLAM_DIGIT_ZERO + 9) { out += String(cp - ADLAM_DIGIT_ZERO); continue; }
    out += ADLAM_PUNCT_LATIN[ch] ?? ch;
  }
  return out;
}

// ───────────────────────── typing from a Latin keyboard ─────────────────────────

/** «;» after these letters cycles through their variants (as in Latin Fulfulde typing). */
const CYCLES = [['b', 'ɓ'], ['d', 'ɗ'], ['y', 'ƴ'], ['n', 'ɲ', 'ŋ']];
const CYCLE_NEXT = new Map<number, number | null>();
for (const c of CYCLES) c.forEach((l, i) => CYCLE_NEXT.set(LATIN_INDEX.get(l)!, i + 1 < c.length ? LATIN_INDEX.get(c[i + 1])! : null));
const CYCLE_BASE = new Map<number, number>();
for (const c of CYCLES) for (const l of c) CYCLE_BASE.set(LATIN_INDEX.get(l)!, LATIN_INDEX.get(c[0])!);

/**
 * Phonetic typing: what a key typed on an ordinary (Latin) keyboard becomes in
 * an Adlam field, given the text before the caret. `remove` characters (code
 * points) before the caret are replaced by `insert`; null = type the key as is.
 *   a…z → letters (Shift for capitals) · a twice → 𞤢𞥄 · a consonant twice → 𞥆
 *   b; d; y; n; n;; → 𞤩 𞤯 𞤰 𞤻 𞤽 · ' → 𞥇 · digits → 𞥐… · , ; ? → ⹁ ⁏ ؟
 */
export function adlamKey(before: string, key: string): { remove: number; insert: string } | null {
  const tail = [...before.slice(-4)];
  const prev = tail[tail.length - 1] ?? '';
  const prev2 = tail[tail.length - 2] ?? '';
  const p = adlamLetter(prev);
  if (key === ';') {
    if (p && CYCLE_NEXT.has(p.index)) {
      const next = CYCLE_NEXT.get(p.index);
      return next == null
        ? { remove: 1, insert: adlamChar(CYCLE_BASE.get(p.index)!, p.capital) + ADLAM_PUNCT.semicolon }
        : { remove: 1, insert: adlamChar(next, p.capital) };
    }
    return { remove: 0, insert: ADLAM_PUNCT.semicolon };
  }
  if (key.length !== 1) return null;
  const lower = key.toLowerCase();
  const index = LATIN_INDEX.get(lower);
  if (index !== undefined && /[a-z]/.test(lower)) {
    // The same letter twice: lengthen the vowel / geminate the consonant (once).
    if (p && p.index === index && !isLengthener(prev2) && !isGemination(prev2)) {
      const already = adlamLetter(prev2)?.index === index; // typed «aaa»: a third letter is a new letter
      if (!already) return { remove: 0, insert: VOWELS.has(index) ? (index === 0 ? ALIF_LENGTHENER : VOWEL_LENGTHENER) : GEMINATION_MARK };
    }
    return { remove: 0, insert: adlamChar(index, key !== lower) };
  }
  if (/[0-9]/.test(key)) return { remove: 0, insert: String.fromCodePoint(ADLAM_DIGIT_ZERO + Number(key)) };
  if (/['’]/.test(key) && p) return { remove: 0, insert: ADLAM_HAMZA };
  if (key === ',' || key === '?') return { remove: 0, insert: LATIN_PUNCT[key] };
  return null;
}
