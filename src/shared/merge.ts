/**
 * Merging the work of another editor.
 *
 * A project is shared by sending a copy ("Export for sharing"); the copy records
 * which project it came from and when (`sync_from`). When it comes back, every
 * entry is compared with ours using that moment as the common base:
 *   - changed only on their side  → taken (update, deletion or restoration);
 *   - changed only on our side    → kept;
 *   - changed on both sides       → conflict: the user chooses ours, theirs, or both merged.
 * Entries added on their side are added. For an unrelated project (no common base)
 * entries are matched by headword and every match is a conflict to decide.
 */
import { mergeEntry, sameHeadword } from './import/mapping';
import type { EntryDoc } from './types';

export interface SideEntry { doc: EntryDoc; deleted: boolean }

export type MergeKind = 'added' | 'updated' | 'deleted' | 'restored' | 'conflict' | 'duplicate';
export type MergeResolution = 'mine' | 'theirs' | 'both' | 'skip';

export interface MergeItem {
  id: string;
  kind: MergeKind;
  headword: string;
  mine: EntryDoc | null;
  mineDeleted: boolean;
  theirs: EntryDoc;
  theirsDeleted: boolean;
  resolution: MergeResolution;
}

export interface MergePlan {
  related: boolean;
  base: string | null;
  items: MergeItem[];
  unchanged: number;
}

/** Content of an entry for comparison (timestamps and computed values left out). */
export function entryContent(d: EntryDoc): string {
  const { updatedAt: _u, createdAt: _c, chapter: _ch, ...rest } = d;
  return JSON.stringify(rest);
}

const changedSince = (d: EntryDoc, base: string | null) => !base || (d.updatedAt ?? '') > base;

export function planMerge(mine: Map<string, SideEntry>, theirs: Map<string, SideEntry>, base: string | null): MergePlan {
  const items: MergeItem[] = [];
  let unchanged = 0;
  const related = base !== null;
  const mineLive = [...mine.values()].filter((m) => !m.deleted).map((m) => m.doc);

  for (const [id, t] of theirs) {
    const m = mine.get(id);
    const base_ = { id, headword: t.doc.headword, theirs: t.doc, theirsDeleted: t.deleted };
    if (!m) {
      if (t.deleted) continue;
      const dup = related ? undefined : mineLive.find((x) => sameHeadword(x.headword, t.doc.headword) === 'same');
      if (dup) items.push({ ...base_, kind: 'duplicate', mine: dup, mineDeleted: false, resolution: 'both' });
      else items.push({ ...base_, kind: 'added', mine: null, mineDeleted: false, resolution: 'theirs' });
      continue;
    }
    if (m.deleted === t.deleted && entryContent(m.doc) === entryContent(t.doc)) { unchanged++; continue; }
    const theyChanged = changedSince(t.doc, base);
    const weChanged = changedSince(m.doc, base);
    const row = { ...base_, mine: m.doc, mineDeleted: m.deleted };
    if (!theyChanged) { unchanged++; continue; }
    if (weChanged) { items.push({ ...row, kind: 'conflict', resolution: 'mine' }); continue; }
    const kind: MergeKind = t.deleted ? 'deleted' : m.deleted ? 'restored' : 'updated';
    items.push({ ...row, kind, resolution: 'theirs' });
  }
  return { related, base, items, unchanged };
}

/** What to write for one item: the new version of the entry, null to delete it, undefined for no change. */
export function resolveItem(it: MergeItem): EntryDoc | null | undefined {
  switch (it.resolution) {
    case 'skip':
    case 'mine':
      return undefined;
    case 'theirs':
      if (it.theirsDeleted) return it.mine && !it.mineDeleted ? null : undefined;
      // A duplicate taken as theirs replaces our entry with the same headword.
      return it.kind === 'duplicate' && it.mine ? { ...it.theirs, id: it.mine.id } : it.theirs;
    case 'both':
      if (!it.mine || it.theirsDeleted) return it.theirsDeleted ? undefined : it.theirs;
      return mergeEntry(it.mine, it.theirs);
  }
}
