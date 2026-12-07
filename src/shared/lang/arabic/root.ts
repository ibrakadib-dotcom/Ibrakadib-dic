/**
 * Root (جذر) handling for root-ordered dictionaries, in the tradition of
 * Lisan al-Arab, al-Mu'jam al-Wasit or Hans Wehr.
 *
 * Roots may be typed as «كتب», «ك ت ب», «ك-ت-ب» or «ك.ت.ب». In root order every
 * hamza is filed under alif and alif maqsura under yeh.
 */
import { ARABIC_ALPHABET, CHAPTER_LABEL, arabicSortKey, type ArabicCollateOptions } from './collate';
import { LEVEL_SEP } from '../latin/collate';
import { stripDiacritics } from './normalize';

const ROOT_FOLD: Record<string, string> = {
  'أ': 'ء', 'إ': 'ء', 'آ': 'ء', 'ؤ': 'ء', 'ئ': 'ء', 'ٱ': 'ء', 'ء': 'ء', 'ى': 'ي', 'ة': 'ت',
};

/** Canonical root letters, without separators or diacritics: «ك ت ب» → «كتب», «س أ ل» → «سءل». */
export function normalizeRoot(root: string): string {
  let out = '';
  for (const ch of stripDiacritics(root)) {
    if (/[\s\-–—.,_/·]/.test(ch)) continue;
    out += ROOT_FOLD[ch] ?? ch;
  }
  return out;
}

/** Display form of a root: letters as typed, separated by spaces («كتب» → «ك ت ب», «أمر» → «أ م ر»). */
export function formatRoot(root: string): string {
  return [...stripDiacritics(root).replace(/[\s\-–—.,_/·]/g, '')].join(' ');
}

/** True when the root is 2–6 Arabic letters. */
export function isValidRoot(root: string): boolean {
  const r = normalizeRoot(root);
  return r.length >= 2 && r.length <= 6 && [...r].every((c) => c === 'ء' || (ARABIC_ALPHABET as readonly string[]).includes(c));
}

function rootPrimary(root: string): string {
  let out = '';
  for (const ch of normalizeRoot(root)) {
    const base = ch === 'ء' ? 'ا' : ch;
    const idx = (ARABIC_ALPHABET as readonly string[]).indexOf(base);
    // hamza is filed under alif but placed before the other alif-initial roots
    if (idx >= 0) out += String.fromCharCode(0x40 + idx) + (ch === 'ء' ? '0' : '1');
  }
  return out;
}

/**
 * Sort key for root order: entries are grouped by root, then ordered by
 * headword inside the root. Entries without a root come last.
 */
export function rootSortKey(root: string | null | undefined, headword: string, opts: ArabicCollateOptions = {}): string {
  const rp = root ? rootPrimary(root) : '';
  return (rp || '￿') + LEVEL_SEP + LEVEL_SEP + arabicSortKey(headword, { ...opts, ignoreArticle: false });
}

/** Chapter letter of a root («ءمر» → «أ», «كتب» → «ك»). */
export function rootChapter(root: string | null | undefined): string {
  const r = root ? normalizeRoot(root) : '';
  if (!r) return '#';
  const base = r[0] === 'ء' ? 'ا' : r[0];
  return CHAPTER_LABEL[base] ?? base;
}
