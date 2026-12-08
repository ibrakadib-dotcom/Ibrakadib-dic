/**
 * Language-aware entry point for sort keys, chapter letters and search
 * normalization. Everything stored in the database goes through here.
 */
import { arabicChapter, arabicSortKey, type ArabicCollateOptions } from './arabic/collate';
import { hasArabic, normalizeArabic } from './arabic/normalize';
import { rootChapter, rootSortKey } from './arabic/root';
import { foldLatin, latinChapter, latinSortKey } from './latin/collate';

export type SortMode = 'alphabetical' | 'root';

/**
 * Version of the sort-key and chapter algorithms. Projects store their keys;
 * when this number grows, keys are recomputed the next time a project is opened.
 * 2: Fulfulde alphabet, letters beyond a–z (ɓ, ŋ, Cyrillic…) no longer ignored.
 */
export const COLLATION_VERSION = 2;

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

export function isRtlLanguage(lang: string): boolean {
  return ['ar', 'fa', 'ur', 'he', 'ps', 'ku', 'yi'].includes(lang.split('-')[0]);
}

/** Alphabetical sort key, regardless of the project's sort mode. */
export function alphabeticalKey(text: string, s: CollationSettings): string {
  if (s.lang === 'ar' || hasArabic(text)) return arabicSortKey(text, s);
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
  if (s.lang === 'ar' || hasArabic(text)) return arabicChapter(text, s);
  return latinChapter(text, s.lang);
}

/**
 * Normalization used for searching and duplicate detection in any language:
 * Arabic diacritics and hamza variants are folded, Latin accents and case are
 * removed, whitespace is collapsed.
 */
export function searchNormalize(s: string): string {
  return foldLatin(normalizeArabic(s)).replace(/\s+/g, ' ').trim();
}
