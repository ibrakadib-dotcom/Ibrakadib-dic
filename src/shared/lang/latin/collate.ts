/**
 * Sort keys for Latin-script languages (French, English, …).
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

/** Primary weight for a single lowercase ASCII letter/digit/space, or '' if ignorable. */
export function latinPrimaryWeight(ch: string, letterBase = 0x40): string {
  const c = ch.charCodeAt(0);
  if (c >= 0x61 && c <= 0x7a) return String.fromCharCode(letterBase + (c - 0x61));
  if (c >= 0x30 && c <= 0x39) return ch; // digits sort before letters
  if (ch === ' ') return ' ';
  return '';
}

/** Decompose a Latin string into collation units. */
export function latinUnits(s: string, letterBase = 0x40): LatinUnit[] {
  const units: LatinUnit[] = [];
  let expanded = '';
  for (const ch of s.normalize('NFC')) expanded += EXPANSIONS[ch] ?? ch;
  const decomposed = expanded.normalize('NFD');
  for (const ch of decomposed) {
    const w = MARK_WEIGHT[ch];
    if (w !== undefined || /\p{M}/u.test(ch)) {
      const last = units[units.length - 1];
      if (last && last.primary) last.secondary = Math.max(last.secondary, w ?? 9);
      continue;
    }
    const lower = ch.toLowerCase();
    const primary = latinPrimaryWeight(lower, letterBase);
    units.push({ primary, secondary: 0, tertiary: ch !== lower ? 1 : 0 });
  }
  return units;
}

export interface LatinCollateOptions {
  /** Compare accents from the end of the word (traditional French). */
  backwardAccents?: boolean;
}

/** Build a sort key for a Latin-script headword. */
export function latinSortKey(s: string, opts: LatinCollateOptions = {}): string {
  const units = latinUnits(s.trim().replace(/\s+/g, ' ')).filter((u) => u.primary);
  const primary = units.map((u) => u.primary).join('');
  let secondary = units.map((u) => String.fromCharCode(0x30 + u.secondary));
  if (opts.backwardAccents) secondary = secondary.reverse();
  const tertiary = units.map((u) => String.fromCharCode(0x30 + u.tertiary)).join('');
  return [primary, secondary.join(''), tertiary, s].join(LEVEL_SEP);
}

/** Accent/case-insensitive folding for search. */
export function foldLatin(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFC')) out += EXPANSIONS[ch] ?? ch;
  return out.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}
