/**
 * Reverse index: target-language words → source headwords, generated from
 * the translations (e.g. a French → Arabic index for an Arabic → French
 * dictionary). Sorted with the collation of the index language.
 */
import type { EntryDoc } from '../types';
import { alphabeticalKey, entryChapter, searchNormalize, type CollationSettings } from '../lang/sortKey';

export interface ReverseRef { entryId: string; headword: string; homonymNo: number | null }
export interface ReverseItem { text: string; chapter: string; refs: ReverseRef[] }

export function buildReverseIndex(entries: EntryDoc[], lang: string): ReverseItem[] {
  const coll: CollationSettings = { lang, sortMode: 'alphabetical', backwardAccents: lang === 'fr', ignoreArticle: lang === 'ar' };
  const items = new Map<string, ReverseItem & { key: string }>();
  for (const e of entries) {
    for (const s of e.senses) {
      for (const t of s.translations) {
        if (t.lang !== lang || !t.text.trim()) continue;
        // A translation cell may hold several equivalents separated by commas/semicolons.
        for (const part of t.text.split(/[;,،؛]/)) {
          const text = part.trim();
          const norm = searchNormalize(text);
          if (!norm) continue;
          let it = items.get(norm);
          if (!it) {
            it = { text, key: alphabeticalKey(text, coll), chapter: entryChapter({ headword: text }, coll), refs: [] };
            items.set(norm, it);
          }
          if (!it.refs.some((r) => r.entryId === e.id)) it.refs.push({ entryId: e.id, headword: e.headword, homonymNo: e.homonymNo });
        }
      }
    }
  }
  return [...items.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ text, chapter, refs }) => ({ text, chapter, refs }));
}
