/**
 * Application state (Zustand).
 *
 * Saving model: edits update `doc` immediately and are written to the
 * project file after a short pause (autosave). Every completed save pushes
 * an entry-level command {before, after} on the undo stack, so undo/redo is
 * unlimited and survives switching between entries.
 */
import { create } from 'zustand';
import {
  emptyEntry, emptySense, targetLanguages, type EntryDoc, type EntrySummary, type ProjectInfo, type SearchQuery,
} from '@shared/types';
import { api } from '../lib/api';
import type { EntryChange } from '@shared/import/mapping';
import { registerProjectFonts } from '../fonts';

/**
 * One undoable change: the entry before and after (null = did not exist / deleted).
 * Imports and bulk edits are a single command holding many entries (`batch`).
 */
export interface Command { entryId: string; before: EntryDoc | null; after: EntryDoc | null; batch?: EntryChange[]; label?: string }

export type Dialog = null | 'newProject' | 'settings' | 'quality' | 'stats' | 'shortcuts' | 'about'
  | 'layout' | 'frontMatter' | 'export' | 'book' | 'fonts' | 'templates' | 'cover'
  | 'import' | 'replace' | 'bulkField' | 'bulkScript'
  | 'aiSettings' | 'aiBatch' | 'aiReview' | 'history' | 'backups' | 'merge';

const AUTOSAVE_MS = 600;
let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;

export interface AppState {
  info: ProjectInfo | null;
  entries: EntrySummary[];
  /** Ids matching the current search, or null when no filter is active. */
  visibleIds: string[] | null;
  query: SearchQuery;

  selectedId: string | null;
  doc: EntryDoc | null;
  /** Last saved version of `doc` (null while a new entry is not yet saved). */
  baseline: EntryDoc | null;
  dirty: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  savedAt: Date | null;
  saveError: string;

  undoStack: Command[];
  redoStack: Command[];

  dialog: Dialog;
  showKeyboard: boolean;
  showPreview: boolean;
  /** Page count of the last full pagination (book preview / PDF export), for the cover spine. */
  bookPages: number | null;
  dark: boolean;
  /** Bumped to ask the editor to focus the headword field. */
  focusHeadwordTick: number;

  // actions
  setProject: (info: ProjectInfo | null) => Promise<void>;
  setInfo: (info: ProjectInfo) => Promise<void>;
  reloadList: () => Promise<void>;
  setQuery: (q: Partial<SearchQuery>) => Promise<void>;
  select: (id: string | null) => Promise<void>;
  selectRelative: (delta: number) => Promise<void>;
  newEntry: (headword?: string) => Promise<void>;
  edit: (fn: (d: EntryDoc) => EntryDoc) => void;
  flush: () => Promise<void>;
  deleteCurrent: () => Promise<void>;
  undo: () => Promise<void>;
  /** Record an import / bulk edit as one undo step. */
  pushBatch: (changes: EntryChange[], label: string) => void;
  redo: () => Promise<void>;
  addSense: () => void;
  setDialog: (d: Dialog) => void;
  toggle: (k: 'showKeyboard' | 'showPreview' | 'dark') => void;
}

const pref = (k: string, d: boolean) => (localStorage.getItem(k) ?? String(d)) === 'true';

export const useApp = create<AppState>((set, get) => {
  /** Apply a stored version of an entry (or delete it) and show it. */
  async function apply(entryId: string, version: EntryDoc | null): Promise<void> {
    if (version) await api('entries:save', version);
    else await api('entries:delete', entryId);
    await get().reloadList();
    if (version) {
      const doc = await api('entries:get', entryId);
      set({ selectedId: entryId, doc, baseline: doc, dirty: false });
    } else if (get().selectedId === entryId) {
      set({ selectedId: null, doc: null, baseline: null, dirty: false });
    }
  }

  /** Undo/redo of a batch: write every entry's before/after version in one transaction. */
  async function applyBatch(changes: EntryChange[], side: 'before' | 'after'): Promise<void> {
    await api('entries:applyMany', changes.map((c) => ({ id: c.entryId, doc: c[side] })));
    await get().reloadList();
    const sel = get().selectedId;
    if (sel && changes.some((c) => c.entryId === sel)) {
      const doc = await api('entries:get', sel);
      set(doc ? { doc, baseline: doc, dirty: false } : { selectedId: null, doc: null, baseline: null, dirty: false });
    }
  }

  async function save(): Promise<void> {
    const { doc, baseline, info } = get();
    if (!doc || !info || !doc.headword.trim()) return;
    set({ saveState: 'saving' });
    try {
      const stored = await api('entries:save', doc);
      const stillSame = get().doc === doc;
      set((s) => ({
        baseline: stored,
        dirty: stillSame ? false : s.dirty,
        saveState: 'saved',
        savedAt: new Date(),
        undoStack: [...s.undoStack, { entryId: doc.id, before: baseline, after: stored }],
        redoStack: [],
      }));
      await get().reloadList();
    } catch (e) {
      set({ saveState: 'error', saveError: e instanceof Error ? e.message : String(e) });
    }
  }

  return {
    info: null,
    entries: [],
    visibleIds: null,
    query: { text: '', scope: 'all', status: 'all' },
    selectedId: null,
    doc: null,
    baseline: null,
    dirty: false,
    saveState: 'idle',
    savedAt: null,
    saveError: '',
    undoStack: [],
    redoStack: [],
    dialog: null,
    bookPages: null,
    showKeyboard: pref('ui.keyboard', false),
    showPreview: pref('ui.preview', true),
    dark: pref('ui.dark', window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false),
    focusHeadwordTick: 0,

    async setProject(info) {
      await get().flush();
      await registerProjectFonts(info?.fonts ?? []);
      set({
        info, entries: [], bookPages: null, visibleIds: null, selectedId: null, doc: null, baseline: null, dirty: false,
        undoStack: [], redoStack: [], saveState: 'idle', savedAt: null,
        query: { text: '', scope: 'all', status: 'all' },
      });
      void api('app:setTitle', info ? `${info.settings.title || info.path.split(/[\\/]/).pop()} — Lexicon Studio` : 'Lexicon Studio');
      if (!info) return;
      await get().reloadList();
      const first = get().entries[0];
      if (first) await get().select(first.id);
    },

    async setInfo(info) {
      await registerProjectFonts(info.fonts);
      set({ info });
      await get().reloadList();
    },

    async reloadList() {
      if (!get().info) return;
      const entries = await api('entries:list');
      set({ entries });
      await get().setQuery({});
    },

    async setQuery(q) {
      const query = { ...get().query, ...q };
      set({ query });
      if (!query.text.trim() && query.status === 'all') { set({ visibleIds: null }); return; }
      const ids = await api('entries:search', query);
      if (JSON.stringify(get().query) === JSON.stringify(query)) set({ visibleIds: ids });
    },

    async select(id) {
      if (id === get().selectedId && get().doc) return;
      await get().flush();
      if (!id) { set({ selectedId: null, doc: null, baseline: null }); return; }
      const doc = await api('entries:get', id);
      set({ selectedId: id, doc, baseline: doc, dirty: false });
    },

    async selectRelative(delta) {
      const { entries, visibleIds, selectedId } = get();
      const ids = visibleIds ?? entries.map((e) => e.id);
      if (!ids.length) return;
      const i = selectedId ? ids.indexOf(selectedId) : -1;
      const next = ids[Math.max(0, Math.min(ids.length - 1, i < 0 ? 0 : i + delta))];
      await get().select(next);
    },

    async newEntry(headword = '') {
      const { info } = get();
      if (!info) return;
      await get().flush();
      const doc = emptyEntry(targetLanguages(info.settings), headword);
      set((s) => ({ selectedId: doc.id, doc, baseline: null, dirty: Boolean(headword), focusHeadwordTick: s.focusHeadwordTick + 1 }));
      if (headword) await get().flush();
    },

    edit(fn) {
      const { doc } = get();
      if (!doc) return;
      set({ doc: fn(doc), dirty: true });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void get().flush(); }, AUTOSAVE_MS);
    },

    async flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (saving) await saving;
      if (!get().dirty) return;
      saving = save().finally(() => { saving = null; });
      await saving;
    },

    async deleteCurrent() {
      await get().flush();
      const { doc, baseline, entries, visibleIds } = get();
      if (!doc) return;
      if (!baseline) { set({ doc: null, selectedId: null, dirty: false }); return; } // never saved
      const ids = visibleIds ?? entries.map((e) => e.id);
      const i = ids.indexOf(doc.id);
      const next = ids[i + 1] ?? ids[i - 1] ?? null;
      await api('entries:delete', doc.id);
      set((s) => ({ undoStack: [...s.undoStack, { entryId: doc.id, before: baseline, after: null }], redoStack: [], selectedId: null, doc: null, baseline: null }));
      await get().reloadList();
      if (next) await get().select(next);
    },

    async undo() {
      await get().flush();
      const cmd = get().undoStack.at(-1);
      if (!cmd) return;
      set((s) => ({ undoStack: s.undoStack.slice(0, -1), redoStack: [...s.redoStack, cmd] }));
      if (cmd.batch) await applyBatch(cmd.batch, 'before');
      else await apply(cmd.entryId, cmd.before);
    },

    pushBatch(changes, label) {
      if (!changes.length) return;
      set((s) => ({ undoStack: [...s.undoStack, { entryId: '', before: null, after: null, batch: changes, label }], redoStack: [] }));
    },

    async redo() {
      await get().flush();
      const cmd = get().redoStack.at(-1);
      if (!cmd) return;
      set((s) => ({ redoStack: s.redoStack.slice(0, -1), undoStack: [...s.undoStack, cmd] }));
      if (cmd.batch) await applyBatch(cmd.batch, 'after');
      else await apply(cmd.entryId, cmd.after);
    },

    addSense() {
      const { info } = get();
      if (!info) return;
      get().edit((d) => ({ ...d, senses: [...d.senses, emptySense(targetLanguages(info.settings))] }));
    },

    setDialog(dialog) { set({ dialog }); },

    toggle(k) {
      const v = !get()[k];
      localStorage.setItem(k === 'dark' ? 'ui.dark' : k === 'showKeyboard' ? 'ui.keyboard' : 'ui.preview', String(v));
      set({ [k]: v } as Partial<AppState>);
    },
  };
});
