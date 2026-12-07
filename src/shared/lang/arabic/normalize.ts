/**
 * Arabic text normalization.
 *
 * Two levels are offered:
 *  - `stripDiacritics`: removes harakat, tanwin, shadda, sukun, superscript alif,
 *    Quranic marks and tatweel, but keeps the letters exactly as written.
 *  - `normalizeArabic`: additionally folds letter variants (hamza carriers,
 *    alif maqsura, ta marbuta, alif wasla…) so that a search for «اسلام»
 *    finds «إسلام» and «الإسْلامُ».
 */

/** Harakat, tanwin, shadda, sukun, dagger alif, Quranic annotation marks. */
export const DIACRITICS_RE = /[ؐ-ًؚ-ٰٟۖ-ۭ࣓-ࣿ]/g;
export const TATWEEL = 'ـ';

export const FATHA = 'َ';
export const DAMMA = 'ُ';
export const KASRA = 'ِ';
export const SUKUN = 'ْ';
export const SHADDA = 'ّ';
export const FATHATAN = 'ً';
export const DAMMATAN = 'ٌ';
export const KASRATAN = 'ٍ';
export const SUPERSCRIPT_ALIF = 'ٰ';

/** True if the character is an Arabic combining mark handled by DIACRITICS_RE. */
export function isArabicMark(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (
    (c >= 0x0610 && c <= 0x061a) ||
    (c >= 0x064b && c <= 0x065f) ||
    c === 0x0670 ||
    (c >= 0x06d6 && c <= 0x06ed) ||
    (c >= 0x08d3 && c <= 0x08ff)
  );
}

/** Remove diacritics and tatweel; letters stay as written. */
export function stripDiacritics(s: string): string {
  return s.normalize('NFC').replace(DIACRITICS_RE, '').split(TATWEEL).join('');
}

/** Variant letters folded to their base letter for searching. */
const LETTER_FOLD: Record<string, string> = {
  'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ٲ': 'ا', 'ٳ': 'ا',
  'ؤ': 'و', 'ئ': 'ي', 'ى': 'ي', 'ی': 'ي', 'ة': 'ه', 'ک': 'ك',
  'ء': 'ء',
};

/** Persian/Urdu digits and Arabic-Indic digits mapped to ASCII. */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Aggressive normalization for matching (search, duplicate detection):
 * diacritics removed, hamza carriers and similar letters folded.
 * ta marbuta is folded to ha, which is what users expect when searching
 * («مدرسه» finds «مدرسة»).
 */
export function normalizeArabic(s: string): string {
  let out = '';
  for (const ch of stripDiacritics(s)) out += LETTER_FOLD[ch] ?? ch;
  return asciiDigits(out);
}

/** True if the string contains at least one Arabic letter. */
export function hasArabic(s: string): boolean {
  return /[؀-ۿݐ-ݿࢠ-ࣿ]/.test(s);
}

const ARTICLE_RE = /^(?:[اٱ][ً-ٰٟ]*ل[ً-ٰٟ]*)/;

/**
 * Remove a leading definite article «ال» / «ٱل» (with any diacritics on it)
 * when at least two letters remain. Returns the input unchanged otherwise.
 */
export function stripArticle(s: string): string {
  const t = s.trimStart();
  const m = ARTICLE_RE.exec(t);
  if (!m) return s;
  const rest = t.slice(m[0].length);
  // A shadda on the following sun letter belongs to the article assimilation; keep the letter.
  if (stripDiacritics(rest).replace(/\s/g, '').length < 2) return s;
  return rest;
}
