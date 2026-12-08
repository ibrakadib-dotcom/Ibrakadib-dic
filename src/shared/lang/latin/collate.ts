/**
 * Sort keys for Latin-script languages (French, English, Fulfulde…).
 *
 * A sort key is a plain string whose binary (code point) order equals the
 * dictionary order, so it can be stored in SQLite and used in ORDER BY.
 *
 * Levels:
 *  1. primary   – base letters, case- and accent-insensitive (œ = oe, ß = ss)
 *  2. secondary – accents. French dictionaries traditionally compare accents
 *                 from the END of the word («backward accents»), giving
 *                 cote < côte < coté < côté (Petit Robert order).
 *  3. tertiary  – case (lower before upper)
 *  4. the raw string, as a final deterministic tie-breaker.
 */

import { FF_ALPHABET, ffStandardize } from '../fulfulde';

export const LEVEL_SEP = '\u0001';

const EXPANSIONS: Record<string, string> = {
  'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', 'Æ': 'AE', 'ß': 'ss', 'ø': 'o', 'Ø': 'O',
  'đ': 'd', 'Đ': 'D', 'ł': 'l', 'Ł': 'L', 'ı': 'i',
};

/** Secondary weight of the combining marks found on one base letter. */
const MARK_WEIGHT: Record<string, number> = {
  '́': 1, // acute
  '̀': 2, // grave
  '̂': 3, // circumflex
  '̈': 4, // diaeresis
  '̧': 5, // cedilla
  '̃': 6, // tilde
  '̌': 7, // caron
  '̊': 8, // ring
};

export interface LatinUnit {
  /** Primary weight character. Empty for ignorable characters. */
  primary: string;
  secondary: number;
  tertiary: number;
}

/**
 * A language whose alphabet adds letters to a–z or orders them differently
 * (sort tailoring). Its letters get consecutive primary weights in that order.
 */
export interface LatinTailoring {
  letters: readonly string[];
  /** Regional spellings folded onto the standard letters before sorting. */
  standardize: (s: string) => string;
}

const TAILORINGS: Record<string, LatinTailoring> = {
  ff: { letters: FF_ALPHABET, standardize: ffStandardize },
};

export function latinTailoring(lang?: string): LatinTailoring | undefined {
  return lang ? TAILORINGS[lang.split('-')[0]] : undefined;
}

/**
 * Letters of African alphabets that, in a language without its own tailoring
 * (a Fulfulde word inside a French dictionary), sort just after their base letter.
 */
const HOOKED: Record<string, string> = {
  'ɓ': 'b', 'Ɓ': 'B', 'ɗ': 'd', 'Ɗ': 'D', 'ƴ': 'y', 'Ƴ': 'Y', 'ƙ': 'k', 'Ƙ': 'K',
  'ŋ': 'n', 'Ŋ': 'N', 'ɲ': 'n', 'Ɲ': 'N', 'ɛ': 'e', 'Ɛ': 'E', 'ɔ': 'o', 'Ɔ': 'O',
};
const HOOKED_WEIGHT = 10;

/** Primary weight for a single lowercase ASCII letter/digit/space, or '' if ignorable. */
export function latinPrimaryWeight(ch: string, letterBase = 0x40): string {
  const c = ch.charCodeAt(0);
  if (c >= 0x61 && c <= 0x7a) return String.fromCharCode(letterBase + (c - 0x61));
  if (c >= 0x30 && c <= 0x39) return ch; // digits sort before letters
  if (ch === ' ') return ' ';
  return '';
}

const weightMaps = new WeakMap<LatinTailoring, Map<number, Map<string, string>>>();
function tailoredWeights(t: LatinTailoring, letterBase: number): Map<string, string> {
  let byBase = weightMaps.get(t);
  if (!byBase) weightMaps.set(t, byBase = new Map());
  let m = byBase.get(letterBase);
  if (!m) {
    m = new Map(t.letters.map((l, i) => [l, String.fromCharCode(letterBase + i)]));
    byBase.set(letterBase, m);
  }
  return m;
}

export interface LatinUnitOptions {
  tailoring?: LatinTailoring;
  /** Give letters of other scripts (Cyrillic, Greek, IPA…) a primary weight after z instead of ignoring them. */
  otherLetters?: boolean;
}

/** Decompose a Latin string into collation units. */
export function latinUnits(s: string, letterBase = 0x40, opts: LatinUnitOptions = {}): LatinUnit[] {
  const units: LatinUnit[] = [];
  const weights = opts.tailoring ? tailoredWeights(opts.tailoring, letterBase) : null;
  const text = opts.tailoring ? opts.tailoring.standardize(s) : s.normalize('NFC');
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const own = weights?.get(lower);
    if (own) { units.push({ primary: own, secondary: 0, tertiary: ch !== lower ? 1 : 0 }); continue; }
    const hooked = HOOKED[ch];
    for (const d of (hooked ?? EXPANSIONS[ch] ?? ch).normalize('NFD')) {
      const w = MARK_WEIGHT[d];
      if (w !== undefined || /\p{M}/u.test(d)) {
        const last = units[units.length - 1];
        if (last && last.primary) last.secondary = Math.max(last.secondary, w ?? 9);
        continue;
      }
      const l = d.toLowerCase();
      const primary = weights?.get(l) ?? (latinPrimaryWeight(l, letterBase) || (opts.otherLetters && /\p{L}/u.test(l) ? l : ''));
      units.push({ primary, secondary: hooked ? HOOKED_WEIGHT : 0, tertiary: d !== l ? 1 : 0 });
    }
  }
  return units;
}

export interface LatinCollateOptions {
  /** Compare accents from the end of the word (traditional French). */
  backwardAccents?: boolean;
  /** Language of the text, for alphabets with their own letter order (Fulfulde…). */
  lang?: string;
}

/** Build a sort key for a Latin-script headword. */
export function latinSortKey(s: string, opts: LatinCollateOptions = {}): string {
  const units = latinUnits(s.trim().replace(/\s+/g, ' '), 0x40, { tailoring: latinTailoring(opts.lang), otherLetters: true })
    .filter((u) => u.primary);
  const primary = units.map((u) => u.primary).join('');
  let secondary = units.map((u) => String.fromCharCode(0x30 + u.secondary));
  if (opts.backwardAccents) secondary = secondary.reverse();
  const tertiary = units.map((u) => String.fromCharCode(0x30 + u.tertiary)).join('');
  return [primary, secondary.join(''), tertiary, s].join(LEVEL_SEP);
}

/** Chapter letter of a Latin-script headword: its first letter in the language's alphabet, capitalised. */
export function latinChapter(s: string, lang?: string): string {
  const t = latinTailoring(lang);
  const u = latinUnits(s.trim(), 0x40, { tailoring: t, otherLetters: true }).find((x) => x.primary && !/[ 0-9]/.test(x.primary));
  if (!u) return '#';
  const i = u.primary.charCodeAt(0) - 0x40;
  if (t && i >= 0 && i < t.letters.length) return t.letters[i].toUpperCase();
  if (i >= 0 && i < 26) return String.fromCharCode(0x41 + i);
  return u.primary.toUpperCase();
}

/** Accent/case-insensitive folding for search. */
export function foldLatin(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) out += EXPANSIONS[ch] ?? ch;
  return out.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
