/**
 * Import (main process): read a source file, then commit the entries the
 * renderer built from it, applying the duplicate policy to entries that
 * already exist in the project. Everything is written in one transaction and
 * returned as a list of {before, after} changes, so the whole import is undone
 * in a single step.
 */
import { basename } from 'node:path';
import { mergeEntry, sameHeadword, type CommitRequest, type CommitResult } from '@shared/import/mapping';
import { detectKind, readCsv, readDocx, readXlsx, type ImportSource } from '@shared/import/readers';
import { searchNormalize } from '@shared/lang/sortKey';
import type { EntryDoc, ProjectLanguage } from '@shared/types';
import type { Project } from './db/Project';

export function readSource(path: string, data: Uint8Array): ImportSource {
  const name = basename(path);
  const kind = detectKind(data, name);
  if (kind === 'xlsx') return { path, name, kind, grids: readXlsx(data), docx: null };
  if (kind === 'docx') return { path, name, kind, grids: [], docx: readDocx(data) };
  const { grid, encoding, delimiter } = readCsv(data, name);
  return { path, name, kind, grids: [grid], docx: null, encoding, delimiter };
}

export function commitImport(p: Project, req: CommitRequest): CommitResult {
  return p.tx(() => {
    // New target languages and select options first, so the entries are valid.
    if (req.newLanguages.length) {
      const s = p.settings;
      const langs: ProjectLanguage[] = [...s.languages];
      for (const code of req.newLanguages) {
        if (!langs.some((l) => l.code === code)) langs.push({ code, role: 'target', position: langs.length });
      }
      p.updateSettings({ ...s, languages: langs });
    }
    if (Object.keys(req.newOptions).length) {
      p.saveFields(p.listFields().map((f) => {
        const add = req.newOptions[f.key];
        return add ? { ...f, options: [...f.options, ...add.filter((o) => !f.options.includes(o))] } : f;
      }));
    }

    const result: CommitResult = { changes: [], added: 0, merged: 0, replaced: 0, skipped: 0 };
    const idMap = new Map<string, string>();
    const toSave: EntryDoc[] = [];
    const before = new Map<string, EntryDoc | null>();
    const summaries = p.listEntries();

    for (const d of req.drafts) {
      const existing = d.dupOf ? p.getEntry(d.dupOf) : null;
      if (!existing || req.policy === 'add') {
        toSave.push(d.doc); before.set(d.doc.id, null); idMap.set(d.doc.id, d.doc.id); result.added++;
        continue;
      }
      if (req.policy === 'skip') { idMap.set(d.doc.id, existing.id); result.skipped++; continue; }
      if (req.policy === 'merge' || req.policy === 'replace') {
        const base = toSave.find((x) => x.id === existing.id) ?? existing;
        const next = req.policy === 'merge'
          ? mergeEntry(base, d.doc)
          : { ...d.doc, id: existing.id, createdAt: existing.createdAt, images: existing.images };
        if (!before.has(existing.id)) before.set(existing.id, existing);
        const i = toSave.findIndex((x) => x.id === existing.id);
        if (i >= 0) toSave[i] = next; else toSave.push(next);
        idMap.set(d.doc.id, existing.id);
        req.policy === 'merge' ? result.merged++ : result.replaced++;
        continue;
      }
      // homonym: number the existing entries with this headword, then the new one after them
      const group = summaries.filter((s) => searchNormalize(s.headword) === searchNormalize(d.doc.headword) && sameHeadword(s.headword, d.doc.headword));
      let max = 0;
      group.forEach((s, k) => {
        const cur = toSave.find((x) => x.id === s.id) ?? p.getEntry(s.id);
        if (!cur) return;
        if (cur.homonymNo === null) {
          if (!before.has(cur.id)) before.set(cur.id, cur);
          const numbered = { ...cur, homonymNo: k + 1 };
          const i = toSave.findIndex((x) => x.id === cur.id);
          if (i >= 0) toSave[i] = numbered; else toSave.push(numbered);
          max = Math.max(max, k + 1);
        } else max = Math.max(max, cur.homonymNo);
      });
      const nd = { ...d.doc, homonymNo: max + 1 };
      toSave.push(nd); before.set(nd.id, null); idMap.set(d.doc.id, nd.id); result.added++;
    }

    // Cross-references may point to drafts that were merged into existing entries.
    for (const doc of toSave) {
      for (const r of doc.relations) if (r.toEntryId && idMap.has(r.toEntryId)) r.toEntryId = idMap.get(r.toEntryId)!;
    }
    // Pass 1 without relations (targets may not exist yet), pass 2 with them.
    const saved = new Map<string, EntryDoc>();
    for (const doc of toSave) saved.set(doc.id, p.saveEntry({ ...doc, relations: doc.relations.length ? [] : doc.relations }, 'import'));
    for (const doc of toSave) if (doc.relations.length) saved.set(doc.id, p.saveEntry(doc, 'import'));
    for (const doc of toSave) result.changes.push({ entryId: doc.id, before: before.get(doc.id) ?? null, after: saved.get(doc.id)! });
    return result;
  });
}

/** Apply a batch of entry versions (undo/redo of imports and bulk edits). */
export function applyVersions(p: Project, items: { id: string; doc: EntryDoc | null }[]): void {
  p.tx(() => {
    for (const it of items) {
      if (it.doc) p.saveEntry({ ...it.doc, relations: [] });
      else p.deleteEntry(it.id);
    }
    for (const it of items) if (it.doc?.relations.length) p.saveEntry(it.doc);
  });
}
