/**
 * Sharing a project with another editor and merging their work back.
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { planMerge, resolveItem, type MergeItem, type MergePlan, type SideEntry } from '@shared/merge';
import type { EntryChange } from '@shared/import/mapping';
import type { FieldDef, ProjectLanguage } from '@shared/types';
import { Project } from './db/Project';

/** Write a copy for another editor; the copy remembers where it came from and when. */
export function exportForSharing(p: Project, file: string): void {
  const uid = p.uid;
  p.backupTo(file);
  const copy = Project.open(file);
  try {
    copy.syncFrom = { uid, ts: new Date().toISOString() };
  } finally {
    copy.close();
  }
}

interface MediaBlob { mime: string; width: number; height: number; data: Uint8Array }
interface Source { file: string; title: string; languages: ProjectLanguage[]; fields: FieldDef[]; media: Map<string, MediaBlob> }
let pending: Source | null = null;

/** Read another copy of the project (or any project) and compare it with ours. */
export function openForMerge(p: Project, file: string): MergePlan & { file: string; title: string } {
  // Work on a temporary copy: opening may migrate the file, and the original must stay untouched.
  const dir = mkdtempSync(join(tmpdir(), 'lex-merge-'));
  const tmp = join(dir, 'theirs.lexproj');
  copyFileSync(file, tmp);
  const other = Project.open(tmp);
  try {
    const mine = new Map<string, SideEntry>(p.allEntriesForMerge().map((x) => [x.doc.id, x]));
    const theirs = new Map<string, SideEntry>(other.allEntriesForMerge().map((x) => [x.doc.id, x]));
    const ours = p.uid;
    const base = other.syncFrom?.uid === ours ? other.syncFrom.ts
      : p.syncFrom?.uid === other.uid ? p.syncFrom.ts
      : null;
    const title = other.settings.title || basename(file, '.lexproj');
    // Images their entries use that we do not have.
    const media = new Map<string, MediaBlob>();
    for (const t of theirs.values()) for (const img of t.doc.images) {
      if (media.has(img.mediaId) || p.mediaInfo(img.mediaId)) continue;
      const m = other.getMedia(img.mediaId);
      if (m) media.set(img.mediaId, { mime: m.mime, width: m.width, height: m.height, data: m.data });
    }
    pending = { file, title, languages: other.settings.languages, fields: other.listFields(), media };
    return { ...planMerge(mine, theirs, base), file, title };
  } finally {
    other.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Apply the user's decisions; languages and field options of the other copy are added first. */
export function applyMerge(p: Project, items: MergeItem[]): EntryChange[] {
  return p.tx(() => {
    if (pending) {
      const s = p.settings;
      const langs = [...s.languages];
      for (const l of pending.languages) if (!langs.some((x) => x.code === l.code)) langs.push({ ...l, role: 'target', position: langs.length });
      if (langs.length !== s.languages.length) p.updateSettings({ ...s, languages: langs });
      const mineFields = p.listFields();
      const fields = mineFields.map((f) => {
        const o = pending!.fields.find((x) => x.key === f.key);
        return o ? { ...f, options: [...f.options, ...o.options.filter((x) => !f.options.includes(x))] } : f;
      });
      for (const o of pending.fields) if (!mineFields.some((f) => f.key === o.key)) fields.push({ ...o, position: fields.length });
      p.saveFields(fields);
    }
    const changes: EntryChange[] = [];
    // Pass 1 without relations (their targets may be added later in this merge), pass 2 with them.
    const writes: { before: ReturnType<Project['getEntry']>; doc: NonNullable<ReturnType<typeof resolveItem>> }[] = [];
    for (const it of items) {
      const doc = resolveItem(it);
      if (doc === undefined) continue;
      const id = doc ? doc.id : it.id;
      const before = p.getEntry(id);
      if (doc === null) {
        if (before) { p.deleteEntry(id, 'merge'); changes.push({ entryId: id, before, after: null }); }
        continue;
      }
      for (const img of doc.images) {
        const m = !p.mediaInfo(img.mediaId) && pending?.media.get(img.mediaId);
        if (m) img.mediaId = p.addMedia(m.data, m.mime, m.width, m.height).id;
      }
      doc.images = doc.images.filter((img) => p.mediaInfo(img.mediaId));
      p.saveEntry({ ...doc, relations: [] }, 'merge');
      writes.push({ before, doc });
    }
    for (const w of writes) {
      const saved = p.saveEntry(w.doc, 'merge');
      changes.push({ entryId: w.doc.id, before: w.before, after: saved });
    }
    return changes;
  });
}
