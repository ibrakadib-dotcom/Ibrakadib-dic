/**
 * Language-aware entry point for sort keys, chapter letters and search
 * normalization. Everything stored in the database goes through here.
 */
import { adlamChapter, adlamSortKey, adlamToLatin, hasAdlam } from './adlam';
import { arabicChapter, arabicSortKey, type ArabicCollateOptions } from './arabic/collate';
import { hasArabic, normalizeArabic } from './arabic/normalize';
import { rootChapter, rootSortKey } from './arabic/root';
import { foldLatin, latinChapter, latinSortKey } from './latin/collate';

export type SortMode = 'alphabetical' | 'root';

/**
 * Version of the sort-key and chapter algorithms. Projects store their keys;
 * when this number grows, keys are recomputed the next time a project is opened.
 * 2: Fulfulde alphabet, letters beyond a–z (ɓ, ŋ, Cyrillic…) no longer ignored.
 * 3: Adlam script; extended Arabic letters (Ajami, Persian, Urdu: پ ڤ ڭ ݒ…) sorted
 *    after their base letter instead of being ignored; search text of Adlam spelled in Latin.
 * 4: letters encoded for Adamawa Fulfulde (ࢡ ࢨ ࢩ) sorted after ب and ي.
 */
export const COLLATION_VERSION = 4;

export interface CollationSettings extends ArabicCollateOptions {
  /** Language code of the headwords (source language). */
  lang: string;
  sortMode: SortMode;
  /** French-style backward accent comparison. Defaults to true for 'fr'. */
  backwardAccents?: boolean;
}

export interface SortInput {
  headword: string;
  /** Optional manual override («يُرتَّب كـ»). */
  sortAs?: string | null;
  root?: string | null;
}

const RTL_SCRIPTS = ['Arab', 'Adlm', 'Hebr', 'Thaa', 'Nkoo', 'Syrc', 'Rohg', 'Mand', 'Samr'];
const RTL_LANGS = ['ar', 'fa', 'ur', 'he', 'ps', 'ku', 'yi', 'dv', 'sd', 'ug'];

/** Script subtag of a BCP 47 code ('ff-Adlm' → 'Adlm'), if any. */
export function scriptOf(lang: string): string | undefined {
  const script = lang.split('-').slice(1).find((p) => /^[A-Za-z]{4}$/.test(p));
  return script && script[0].toUpperCase() + script.slice(1).toLowerCase();
}

/** Right-to-left language? The script subtag wins over the language ('ff-Adlm', 'ff-Arab' are RTL; 'ku-Latn' is not). */
export function isRtlLanguage(lang: string): boolean {
  const script = scriptOf(lang);
  if (script) return RTL_SCRIPTS.includes(script);
  return RTL_LANGS.includes(lang.split('-')[0]);
}

/** Separator between items of a list in a language (Arabic comma, Adlam comma ⹁, or Latin comma). */
export function listSep(lang: string): string {
  if (scriptOf(lang) === 'Adlm') return '⹁ ';
  return isRtlLanguage(lang) ? '، ' : ', ';
}

/** Headword text in Adlam (by the language's script, or by its letters)? */
const usesAdlam = (lang: string, text: string) => scriptOf(lang) === 'Adlm' || hasAdlam(text);
/** Headword text in Arabic script? */
const usesArabic = (lang: string, text: string) => lang === 'ar' || scriptOf(lang) === 'Arab' || hasArabic(text);

/** The article «ال» is only ignored in Arabic itself (not in Ajami, Persian, Urdu…). */
const arabicOptions = (s: CollationSettings): ArabicCollateOptions =>
  (s.lang.split('-')[0] === 'ar' ? s : { ...s, ignoreArticle: false });

/** Alphabetical sort key, regardless of the project's sort mode. */
export function alphabeticalKey(text: string, s: CollationSettings): string {
  if (usesAdlam(s.lang, text)) return adlamSortKey(text);
  if (usesArabic(s.lang, text)) return arabicSortKey(text, arabicOptions(s));
  return latinSortKey(text, { backwardAccents: s.backwardAccents ?? s.lang === 'fr', lang: s.lang });
}

/** Sort key stored in `entries.sort_key` for the project's sort mode. */
export function entrySortKey(e: SortInput, s: CollationSettings): string {
  const text = e.sortAs?.trim() || e.headword;
  if (s.sortMode === 'root' && s.lang === 'ar') return rootSortKey(e.root, text, s);
  return alphabeticalKey(text, s);
}

/** Chapter (باب / lettre) the entry is filed under. */
export function entryChapter(e: SortInput, s: CollationSettings): string {
  const text = e.sortAs?.trim() || e.headword;
  if (s.sortMode === 'root' && s.lang === 'ar') return rootChapter(e.root);
  if (usesAdlam(s.lang, text)) return adlamChapter(text);
  if (usesArabic(s.lang, text)) return arabicChapter(text, arabicOptions(s));
  return latinChapter(text, s.lang);
}

/**
 * Normalization used for searching and duplicate detection in any language:
 * Arabic diacritics and hamza variants are folded, Latin accents and case are
 * removed, whitespace is collapsed. Adlam is spelled in Latin letters, so
 * «baaba» finds «𞤦𞤢𞥄𞤦𞤢» and the other way round.
 */
export function searchNormalize(s: string): string {
  return foldLatin(normalizeArabic(hasAdlam(s) ? adlamToLatin(s) : s)).replace(/\s+/g, ' ').trim();
}
