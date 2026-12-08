/**
 * Arabic dictionary collation.
 *
 * Produces sort keys whose binary order matches the order used in printed
 * alphabetical Arabic dictionaries:
 *
 *   ا ب ت ث ج ح خ د ذ ر ز س ش ص ض ط ظ ع غ ف ق ك ل م ن ه و ي
 *
 * Level 1 (primary)   – base letters only. Hamza is filed under its carrier
 *                       (أ إ آ ء → ا, ؤ → و, ئ → ي) or, in `hamzaMode: 'alif'`,
 *                       every hamza is filed under alif. ى → ي, ة → ت (or ه).
 * Level 2 (secondary) – the letter variant (ا < أ < إ < آ …), so that «امر»
 *                       and «أمر» are adjacent but in a stable order.
 * Level 3 (tertiary)  – diacritics (none < sukun < fatha < … ; shadda last),
 *                       so «عَلِمَ» precedes «عَلَّمَ».
 * Level 4             – the raw string.
 *
 * Optionally the definite article «ال» is ignored (the usual convention for
 * alphabetical dictionaries that keep the article in the headword).
 *
 * Letters beyond the 28 (Persian, Urdu, and the Ajami letters of African
 * languages such as Fulfulde, Hausa or Wolof: پ چ ژ گ ٻ ڽ ݧ ڤ …) are letters
 * of their own, filed right after the letter they are built on (پ after ب),
 * each with its own chapter.
 */
import { LEVEL_SEP, latinUnits } from '../latin/collate';
import {
  DAMMA, DAMMATAN, FATHA, FATHATAN, KASRA, KASRATAN, SHADDA, SUKUN, SUPERSCRIPT_ALIF,
  TATWEEL, isArabicMark, stripArticle,
} from './normalize';

/** The 28 letters in dictionary order. Index = primary weight. */
export const ARABIC_ALPHABET = [
  'ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص',
  'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي',
] as const;

/** Name shown for a chapter (باب) in lists and running heads. */
export const CHAPTER_LABEL: Record<string, string> = { 'ا': 'أ' };

export type HamzaMode = 'carrier' | 'alif';
export type TaMarbutaMode = 'ta' | 'ha';

export interface ArabicCollateOptions {
  ignoreArticle?: boolean;
  hamzaMode?: HamzaMode;
  taMarbuta?: TaMarbutaMode;
}

/**
 * Extended letters: [letter, base letter]. Their order after the base letter is
 * the order of this list. (Persian ک and ی stay variants of ك and ي below.)
 */
const EXTENDED: [string, string][] = [
  ['پ', 'ب'], ['ٻ', 'ب'], ['ڀ', 'ب'], ['ݐ', 'ب'], ['ࢠ', 'ب'], ['ࢡ', 'ب'],
  ['ٹ', 'ت'],
  ['چ', 'ج'], ['ڃ', 'ج'], ['ڄ', 'ج'], ['ݘ', 'ح'],
  ['ڈ', 'د'], ['ڊ', 'د'], ['ڎ', 'د'],
  ['ڑ', 'ر'], ['ڙ', 'ز'], ['ژ', 'ز'],
  ['ڟ', 'ط'],
  ['ڠ', 'غ'], ['ݝ', 'ع'],
  ['ڤ', 'ف'], ['ڢ', 'ف'],
  ['ڧ', 'ق'], ['ڨ', 'ق'],
  ['گ', 'ك'], ['ڭ', 'ك'], ['ݣ', 'ك'],
  ['ڽ', 'ن'], ['ݧ', 'ن'], ['ݨ', 'ن'], ['ں', 'ن'],
  ['ۆ', 'و'], ['ۋ', 'و'],
  ['ې', 'ي'], ['ۑ', 'ي'], ['ے', 'ي'], ['ࢨ', 'ي'], ['ࢩ', 'ي'],
];
const EXTENDED_SUB = new Map<string, { base: string; sub: number }>();
const SUB_LETTER = new Map<string, string>(); // `${base}${sub}` → letter
for (const [l, base] of EXTENDED) {
  const sub = 1 + EXTENDED.filter(([, b]) => b === base).findIndex(([x]) => x === l);
  EXTENDED_SUB.set(l, { base, sub });
  SUB_LETTER.set(`${base}${sub}`, l);
}

interface LetterInfo { base: string; variant: number; sub?: number }

function letterInfo(ch: string, opts: ArabicCollateOptions): LetterInfo | null {
  const alifHamza = opts.hamzaMode === 'alif';
  switch (ch) {
    case 'ا': return { base: 'ا', variant: 0 };
    case 'أ': return { base: 'ا', variant: 1 };
    case 'إ': return { base: 'ا', variant: 2 };
    case 'آ': return { base: 'ا', variant: 3 };
    case 'ٱ': return { base: 'ا', variant: 4 };
    case 'ء': return { base: 'ا', variant: 5 };
    case 'ؤ': return alifHamza ? { base: 'ا', variant: 6 } : { base: 'و', variant: 1 };
    case 'ئ': return alifHamza ? { base: 'ا', variant: 7 } : { base: 'ي', variant: 2 };
    case 'ى': return { base: 'ي', variant: 1 };
    case 'ی': return { base: 'ي', variant: 3 }; // Persian yeh
    case 'ک': return { base: 'ك', variant: 1 }; // Persian kaf
    case 'ة': return opts.taMarbuta === 'ha' ? { base: 'ه', variant: 1 } : { base: 'ت', variant: 1 };
    case 'ھ': return { base: 'ه', variant: 2 }; // Urdu heh forms
    case 'ہ': return { base: 'ه', variant: 3 };
    default: {
      const x = EXTENDED_SUB.get(ch);
      if (x) return { base: x.base, variant: 0, sub: x.sub };
      return (ARABIC_ALPHABET as readonly string[]).includes(ch) ? { base: ch, variant: 0 } : null;
    }
  }
}

/** Each of the 28 letters has 16 primary slots: the letter itself, then its extended letters. */
const ARABIC_LETTER_BASE = 0x100; // 0x100..0x2BF : Arabic letters
const SLOTS = 16;
const LATIN_LETTER_BASE = 0x400;  // Latin letters inside an Arabic key sort after Arabic
const arabicWeight = (base: string, sub = 0) =>
  String.fromCharCode(ARABIC_LETTER_BASE + ARABIC_ALPHABET.indexOf(base as (typeof ARABIC_ALPHABET)[number]) * SLOTS + sub);

function markWeight(marks: string[]): number {
  let w = 0;
  for (const m of marks) {
    switch (m) {
      case SUKUN: w = Math.max(w, 1); break;
      case FATHA: w = Math.max(w, 2); break;
      case FATHATAN: w = Math.max(w, 3); break;
      case DAMMA: w = Math.max(w, 4); break;
      case DAMMATAN: w = Math.max(w, 5); break;
      case KASRA: w = Math.max(w, 6); break;
      case KASRATAN: w = Math.max(w, 7); break;
      case SUPERSCRIPT_ALIF: w = Math.max(w, 2); break;
    }
  }
  return marks.includes(SHADDA) ? w + 8 : w;
}

interface Unit { primary: string; secondary: number; tertiary: number }

function arabicUnits(text: string, opts: ArabicCollateOptions): Unit[] {
  const units: Unit[] = [];
  const chars = [...text.normalize('NFC')].filter((c) => c !== TATWEEL);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (isArabicMark(ch)) continue;
    const marks: string[] = [];
    while (i + 1 < chars.length && isArabicMark(chars[i + 1])) marks.push(chars[++i]);

    const info = letterInfo(ch, opts);
    if (info) {
      units.push({
        primary: arabicWeight(info.base, info.sub),
        secondary: info.variant,
        tertiary: markWeight(marks),
      });
      continue;
    }
    if (/\s/.test(ch)) {
      if (units.length && units[units.length - 1].primary !== ' ') units.push({ primary: ' ', secondary: 0, tertiary: 0 });
      continue;
    }
    const digit = /[0-9٠-٩۰-۹]/.test(ch)
      ? String((ch.charCodeAt(0) - (ch >= '۰' ? 0x06f0 : ch >= '٠' ? 0x0660 : 0x30)))
      : null;
    if (digit !== null) { units.push({ primary: digit, secondary: 0, tertiary: 0 }); continue; }
    // Latin letters inside an Arabic headword
    for (const u of latinUnits(ch, LATIN_LETTER_BASE)) if (u.primary) units.push(u);
    // anything else (punctuation, hyphens) is ignorable
  }
  while (units.length && units[units.length - 1].primary === ' ') units.pop();
  return units;
}

function keyFromUnits(units: Unit[], raw: string, articleStripped: boolean): string {
  const w = (n: number) => String.fromCharCode(0x30 + n);
  return [
    units.map((u) => u.primary).join(''),
    units.map((u) => w(u.secondary)).join(''),
    units.map((u) => w(u.tertiary)).join(''),
    // «قمر» before «القمر» when the article is ignored
    articleStripped ? '1' : '0',
    raw,
  ].join(LEVEL_SEP);
}

/** Sort key for an Arabic headword. */
export function arabicSortKey(headword: string, opts: ArabicCollateOptions = {}): string {
  const text = opts.ignoreArticle ? stripArticle(headword) : headword;
  return keyFromUnits(arabicUnits(text, opts), headword, text !== headword);
}

/** Primary-only key (used for grouping and duplicate detection). */
export function arabicPrimaryKey(text: string, opts: ArabicCollateOptions = {}): string {
  return arabicUnits(opts.ignoreArticle ? stripArticle(text) : text, opts).map((u) => u.primary).join('');
}

/** The chapter letter (باب) an Arabic headword is filed under, e.g. «أ», «ب». */
export function arabicChapter(headword: string, opts: ArabicCollateOptions = {}): string {
  const first = arabicUnits(opts.ignoreArticle ? stripArticle(headword) : headword, opts)
    .find((u) => u.primary.charCodeAt(0) >= ARABIC_LETTER_BASE && u.primary.charCodeAt(0) < ARABIC_LETTER_BASE + 28 * SLOTS);
  if (!first) return '#';
  const w = first.primary.charCodeAt(0) - ARABIC_LETTER_BASE;
  const base = ARABIC_ALPHABET[Math.floor(w / SLOTS)];
  const sub = w % SLOTS;
  // An extended letter (پ, ٻ…) has a chapter of its own.
  return sub ? SUB_LETTER.get(`${base}${sub}`) ?? base : CHAPTER_LABEL[base] ?? base;
}

/** Compare two Arabic headwords directly (convenience for tests and UI). */
export function compareArabic(a: string, b: string, opts: ArabicCollateOptions = {}): number {
  const ka = arabicSortKey(a, opts);
  const kb = arabicSortKey(b, opts);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}
