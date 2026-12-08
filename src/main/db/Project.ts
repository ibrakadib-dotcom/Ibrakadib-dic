/**
 * A dictionary project backed by one SQLite file (.lexproj).
 *
 * Every write goes straight to disk (WAL journal), so there is no "unsaved"
 * state to lose. All methods are synchronous; they run in the main process.
 */
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { MIGRATIONS } from './schema';
import { BUILTIN_FIELDS, defaultSettings } from './defaults';
import {
  newId, type EntryDoc, type EntryImage, type MediaInfo, type EntryStatus, type EntrySummary, type Example, type FieldDef,
  type ProjectSettings, type ProjectStats, type QualityIssue, type RelationType, type SearchQuery, type Sense, type UserTemplate,
  type EntryVersion,
} from '@shared/types';
import type { AiTask, Proposal } from '@shared/ai/tasks';
import type { AiSuggestion } from '@shared/ai/settings';
import { COLLATION_VERSION, entryChapter, entrySortKey, isRtlLanguage, searchNormalize, type CollationSettings } from '@shared/lang/sortKey';
import { normalizeRoot } from '@shared/lang/arabic/root';
import { mergeFrontMatter, mergeLayout, type FrontMatter, type LayoutSettings } from '@shared/layout/settings';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { fontKind, readFontInfo, woffToSfnt, missingChars } from '@shared/fonts/sfnt';
import type { FontFaceInfo } from '@shared/fonts/registry';
import { mergeCover, type CoverSettings } from '@shared/layout/cover';

type Row = Record<string, SQLInputValue>;

const now = () => new Date().toISOString();

export class Project {
  readonly db: DatabaseSync;
  private settingsCache: ProjectSettings;

  private constructor(readonly path: string, db: DatabaseSync) {
    this.db = db;
    this.settingsCache = this.readSettings();
  }

  // ───────────────────────── lifecycle ─────────────────────────

  /** Create a new project file. Fails if the file already exists. */
  static create(path: string, settings: Partial<ProjectSettings> = {}): Project {
    if (existsSync(path)) throw new Error(`File already exists: ${path}`);
    const db = Project.connect(path);
    Project.migrate(db);
    const s = defaultSettings(settings);
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('settings', JSON.stringify(s));
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('created_at', now());
    BUILTIN_FIELDS.forEach((f, i) => {
      db.prepare(`INSERT INTO field_defs (id, key, label_ar, label_fr, label_en, type, options, level, is_builtin, visible, position)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`)
        .run(newId(), f.key, f.labels.ar, f.labels.fr, f.labels.en, f.type, JSON.stringify(f.options), f.level, f.visible === false ? 0 : 1, i);
    });
    const p = new Project(path, db);
    p.syncLanguages();
    p.setMetaJson('collation_version', COLLATION_VERSION);
    return p;
  }

  /** Open an existing project, upgrading its schema if needed. */
  static open(path: string): Project {
    if (!existsSync(path)) throw new Error(`File not found: ${path}`);
    const db = Project.connect(path);
    const ok = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get();
    if (!ok) { db.close(); throw new Error('Not a Lexicon Studio project'); }
    Project.migrate(db);
    const p = new Project(path, db);
    // Sort keys are stored: recompute them when the sorting rules of the app changed.
    const version = p.metaJson<number>('collation_version') ?? 1;
    if (version < COLLATION_VERSION) {
      p.resort();
      if (version < 3) p.reindexText(); // search text of Adlam changed in version 3
      p.setMetaJson('collation_version', COLLATION_VERSION);
    }
    return p;
  }

  private static connect(path: string): DatabaseSync {
    const db = new DatabaseSync(path);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
    return db;
  }

  private static migrate(db: DatabaseSync): void {
    const current = Number((db.prepare('PRAGMA user_version').get() as Row).user_version);
    if (current > MIGRATIONS.length) {
      throw new Error('This project was created by a newer version of Lexicon Studio');
    }
    for (let v = current; v < MIGRATIONS.length; v++) {
      db.exec('BEGIN');
      try {
        db.exec(MIGRATIONS[v]);
        db.exec(`PRAGMA user_version = ${v + 1}`);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  }

  close(): void {
    try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
    this.db.close();
  }

  /** Run `fn` inside a transaction. Nested calls join the outer transaction. */
  private depth = 0;
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.depth++;
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.depth--;
    }
  }

  // ───────────────────────── settings & fields ─────────────────────────

  private readSettings(): ProjectSettings {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'settings'").get() as Row | undefined;
    return defaultSettings(row ? JSON.parse(String(row.value)) : {});
  }

  get settings(): ProjectSettings {
    return this.settingsCache;
  }

  get collation(): CollationSettings {
    const s = this.settingsCache;
    return {
      lang: s.languages.find((l) => l.role === 'source')?.code ?? 'ar',
      sortMode: s.sortMode,
      ignoreArticle: s.ignoreArticle,
      hamzaMode: s.hamzaMode,
      taMarbuta: s.taMarbuta,
      backwardAccents: s.backwardAccents,
    };
  }

  /** Save settings; re-sorts every entry when a collation option changed. */
  updateSettings(next: ProjectSettings): void {
    const before = JSON.stringify(this.collation);
    this.tx(() => {
      this.db.prepare("INSERT INTO meta (key, value) VALUES ('settings', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(JSON.stringify(next));
      this.settingsCache = next;
      this.syncLanguages();
      if (JSON.stringify(this.collation) !== before) this.resort();
    });
  }

  private syncLanguages(): void {
    this.db.exec('DELETE FROM languages');
    const ins = this.db.prepare('INSERT INTO languages (code, role, position, direction) VALUES (?, ?, ?, ?)');
    for (const l of this.settingsCache.languages) ins.run(l.code, l.role, l.position, isRtlLanguage(l.code) ? 'rtl' : 'ltr');
  }

  /** Recompute sort keys and chapters of all entries (after a collation change). */
  resort(): void {
    const c = this.collation;
    const rows = this.db.prepare('SELECT id, headword, sort_as, root FROM entries').all() as Row[];
    const upd = this.db.prepare('UPDATE entries SET sort_key = ?, chapter = ? WHERE id = ?');
    this.tx(() => {
      for (const r of rows) {
        const input = { headword: String(r.headword), sortAs: String(r.sort_as), root: String(r.root) };
        upd.run(entrySortKey(input, c), entryChapter(input, c), String(r.id));
      }
    });
  }

  /** Recompute the normalized search text of every entry (after a change of searchNormalize). */
  reindexText(): void {
    const ids = (this.db.prepare('SELECT id FROM entries WHERE deleted_at IS NULL').all() as Row[]).map((r) => String(r.id));
    this.tx(() => {
      this.db.exec('DELETE FROM search_fts');
      for (const r of this.db.prepare('SELECT id, headword FROM entries').all() as Row[])
        this.db.prepare('UPDATE entries SET headword_plain = ? WHERE id = ?').run(searchNormalize(String(r.headword)), String(r.id));
      for (const r of this.db.prepare('SELECT id, text FROM translations').all() as Row[])
        this.db.prepare('UPDATE translations SET text_plain = ? WHERE id = ?').run(searchNormalize(String(r.text)), String(r.id));
      for (const id of ids) { const doc = this.getEntry(id); if (doc) this.indexEntry(doc); }
    });
  }

  listFields(): FieldDef[] {
    return (this.db.prepare('SELECT * FROM field_defs ORDER BY position').all() as Row[]).map((r) => ({
      id: String(r.id),
      key: String(r.key),
      labels: { ar: String(r.label_ar), fr: String(r.label_fr), en: String(r.label_en) },
      type: r.type as FieldDef['type'],
      options: JSON.parse(String(r.options)),
      level: r.level as FieldDef['level'],
      builtin: Boolean(r.is_builtin),
      visible: Boolean(r.visible),
      position: Number(r.position),
    }));
  }

  /** Insert or update field definitions. Builtin fields keep their key and type. */
  saveFields(fields: FieldDef[]): void {
    this.tx(() => {
      const existing = new Map(this.listFields().map((f) => [f.id, f]));
      const keep = new Set(fields.map((f) => f.id));
      for (const f of existing.values()) {
        if (!keep.has(f.id) && !f.builtin) {
          this.db.prepare('DELETE FROM field_values WHERE field_key = ?').run(f.key);
          this.db.prepare('DELETE FROM field_defs WHERE id = ?').run(f.id);
        }
      }
      fields.forEach((f, i) => {
        const old = existing.get(f.id);
        if (old) {
          this.db.prepare(`UPDATE field_defs SET label_ar = ?, label_fr = ?, label_en = ?, options = ?, visible = ?, position = ?,
                           type = ?, level = ? WHERE id = ?`)
            .run(f.labels.ar, f.labels.fr, f.labels.en, JSON.stringify(f.options), f.visible ? 1 : 0, i,
              old.builtin ? old.type : f.type, old.builtin ? old.level : f.level, f.id);
        } else {
          const key = f.key.startsWith('custom_') ? f.key : `custom_${f.key || newId().slice(0, 8)}`;
          this.db.prepare(`INSERT INTO field_defs (id, key, label_ar, label_fr, label_en, type, options, level, is_builtin, visible, position)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
            .run(f.id, key, f.labels.ar, f.labels.fr, f.labels.en, f.type, JSON.stringify(f.options), f.level, f.visible ? 1 : 0, i);
        }
      });
    });
  }

  // ───────────────────────── entries: read ─────────────────────────

  /** All live entries in dictionary order, as light list rows. */
  listEntries(): EntrySummary[] {
    const rows = this.db.prepare(`
      SELECT e.id, e.headword, e.homonym_no, e.chapter, e.status, e.ai_flag, e.root,
        (SELECT t.text FROM senses s JOIN translations t ON t.sense_id = s.id
          WHERE s.entry_id = e.id AND t.text <> '' ORDER BY s.position, t.position LIMIT 1) AS gloss
      FROM entries e
      WHERE e.deleted_at IS NULL
      ORDER BY e.sort_key, COALESCE(e.homonym_no, 0)`).all() as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      headword: String(r.headword),
      homonymNo: r.homonym_no == null ? null : Number(r.homonym_no),
      chapter: String(r.chapter),
      status: r.status as EntryStatus,
      aiFlag: Boolean(r.ai_flag),
      root: String(r.root),
      gloss: r.gloss == null ? '' : String(r.gloss),
    }));
  }

  getEntry(id: string, includeDeleted = false): EntryDoc | null {
    const e = this.db.prepare(`SELECT * FROM entries WHERE id = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`).get(id) as Row | undefined;
    if (!e) return null;

    const fieldRows = this.db.prepare('SELECT owner_id, field_key, value FROM field_values WHERE entry_id = ?').all(id) as Row[];
    const fieldsOf = (owner: string) =>
      Object.fromEntries(fieldRows.filter((f) => f.owner_id === owner).map((f) => [String(f.field_key), String(f.value)]));

    const senses: Sense[] = (this.db.prepare('SELECT * FROM senses WHERE entry_id = ? ORDER BY position').all(id) as Row[]).map((s) => {
      const sid = String(s.id);
      const translations = (this.db.prepare('SELECT id, lang, text FROM translations WHERE sense_id = ? ORDER BY position').all(sid) as Row[])
        .map((t) => ({ id: String(t.id), lang: String(t.lang), text: String(t.text) }));
      const examples: Example[] = (this.db.prepare('SELECT id FROM examples WHERE sense_id = ? ORDER BY position').all(sid) as Row[]).map((x) => {
        const texts = this.db.prepare('SELECT lang, text FROM example_texts WHERE example_id = ?').all(String(x.id)) as Row[];
        return { id: String(x.id), texts: Object.fromEntries(texts.map((t) => [String(t.lang), String(t.text)])) };
      });
      return { id: sid, definition: String(s.definition), translations, examples, fields: fieldsOf(sid) };
    });

    const relations = (this.db.prepare(`
      SELECT r.id, r.type, r.to_entry, COALESCE(t.headword, r.to_text) AS to_text
      FROM relations r LEFT JOIN entries t ON t.id = r.to_entry
      WHERE r.from_entry = ? ORDER BY r.position`).all(id) as Row[])
      .map((r) => ({ id: String(r.id), type: r.type as RelationType, toEntryId: r.to_entry == null ? null : String(r.to_entry), toText: String(r.to_text) }));

    const footnotes = (this.db.prepare('SELECT id, text FROM footnotes WHERE entry_id = ? ORDER BY position').all(id) as Row[])
      .map((f) => ({ id: String(f.id), text: String(f.text) }));

    const images = (this.db.prepare('SELECT * FROM entry_images WHERE entry_id = ? ORDER BY position').all(id) as Row[]).map(imageFromRow);

    return {
      id,
      headword: String(e.headword),
      sortAs: String(e.sort_as),
      root: String(e.root),
      homonymNo: e.homonym_no == null ? null : Number(e.homonym_no),
      status: e.status as EntryStatus,
      aiFlag: Boolean(e.ai_flag),
      fields: fieldsOf(id),
      senses,
      relations,
      footnotes,
      images,
      chapter: String(e.chapter),
      createdAt: String(e.created_at),
      updatedAt: String(e.updated_at),
    };
  }

  getEntries(ids: string[]): EntryDoc[] {
    return ids.map((id) => this.getEntry(id)).filter((e): e is EntryDoc => e !== null);
  }

  // ───────────────────────── entries: write ─────────────────────────

  /**
   * Insert or replace an entry and all its children in one transaction.
   * Restores a soft-deleted entry with the same id. Returns the stored entry.
   */
  saveEntry(doc: EntryDoc, author?: string): EntryDoc {
    return this.tx(() => {
      const before = this.getEntry(doc.id, true);
      const existed = this.db.prepare('SELECT deleted_at FROM entries WHERE id = ?').get(doc.id) as Row | undefined;
      const ts = now();
      const c = this.collation;
      const sortInput = { headword: doc.headword, sortAs: doc.sortAs, root: doc.root };
      const values = {
        headword: doc.headword.trim(),
        plain: searchNormalize(doc.headword),
        sortKey: entrySortKey(sortInput, c),
        chapter: entryChapter(sortInput, c),
        rootPlain: normalizeRoot(doc.root),
      };

      if (existed) {
        this.db.prepare(`UPDATE entries SET headword = ?, headword_plain = ?, sort_as = ?, sort_key = ?, chapter = ?, root = ?, root_plain = ?,
                         homonym_no = ?, status = ?, ai_flag = ?, updated_at = ?, updated_by = ?, deleted_at = NULL WHERE id = ?`)
          .run(values.headword, values.plain, doc.sortAs, values.sortKey, values.chapter, doc.root, values.rootPlain,
            doc.homonymNo, doc.status, doc.aiFlag ? 1 : 0, ts, author ?? null, doc.id);
      } else {
        this.db.prepare(`INSERT INTO entries (id, headword, headword_plain, sort_as, sort_key, chapter, root, root_plain, homonym_no, status,
                         ai_flag, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(doc.id, values.headword, values.plain, doc.sortAs, values.sortKey, values.chapter, doc.root, values.rootPlain,
            doc.homonymNo, doc.status, doc.aiFlag ? 1 : 0, doc.createdAt ?? ts, ts, author ?? null);
      }

      this.writeChildren(doc);
      this.indexEntry(doc);

      // Keep the fallback text of incoming cross-references in sync with the headword.
      this.db.prepare('UPDATE relations SET to_text = ? WHERE to_entry = ?').run(values.headword, doc.id);

      const after = this.getEntry(doc.id)!;
      const op = !existed ? 'insert' : existed.deleted_at != null ? 'restore' : 'update';
      this.log(op, doc.id, before, after, author);
      return after;
    });
  }

  private writeChildren(doc: EntryDoc): void {
    const id = doc.id;
    this.db.prepare('DELETE FROM senses WHERE entry_id = ?').run(id);
    this.db.prepare('DELETE FROM field_values WHERE entry_id = ?').run(id);
    this.db.prepare('DELETE FROM relations WHERE from_entry = ?').run(id);
    this.db.prepare('DELETE FROM footnotes WHERE entry_id = ?').run(id);

    const insField = this.db.prepare('INSERT INTO field_values (owner_id, entry_id, field_key, value) VALUES (?, ?, ?, ?)');
    for (const [k, v] of Object.entries(doc.fields)) if (v !== '' && v != null) insField.run(id, id, k, v);

    const insSense = this.db.prepare('INSERT INTO senses (id, entry_id, position, definition) VALUES (?, ?, ?, ?)');
    const insTr = this.db.prepare('INSERT INTO translations (id, sense_id, lang, text, text_plain, position) VALUES (?, ?, ?, ?, ?, ?)');
    const insEx = this.db.prepare('INSERT INTO examples (id, sense_id, position) VALUES (?, ?, ?)');
    const insExT = this.db.prepare('INSERT INTO example_texts (example_id, lang, text) VALUES (?, ?, ?)');
    doc.senses.forEach((s, si) => {
      insSense.run(s.id, id, si, s.definition ?? '');
      s.translations.forEach((t, ti) => insTr.run(t.id, s.id, t.lang, t.text, searchNormalize(t.text), ti));
      s.examples.forEach((x, xi) => {
        insEx.run(x.id, s.id, xi);
        for (const [lang, text] of Object.entries(x.texts)) if (text) insExT.run(x.id, lang, text);
      });
      for (const [k, v] of Object.entries(s.fields)) if (v !== '' && v != null) insField.run(s.id, id, k, v);
    });

    const insRel = this.db.prepare('INSERT INTO relations (id, from_entry, to_entry, to_text, type, position) VALUES (?, ?, ?, ?, ?, ?)');
    doc.relations.forEach((r, i) => {
      const target = r.toEntryId && this.db.prepare('SELECT 1 FROM entries WHERE id = ?').get(r.toEntryId) ? r.toEntryId : null;
      insRel.run(r.id, id, target, r.toText, r.type, i);
    });

    const insFn = this.db.prepare('INSERT INTO footnotes (id, entry_id, anchor, text, position) VALUES (?, ?, NULL, ?, ?)');
    doc.footnotes.forEach((f, i) => insFn.run(f.id, id, f.text, i));

    this.db.prepare('DELETE FROM entry_images WHERE entry_id = ?').run(id);
    const insImg = this.db.prepare('INSERT INTO entry_images (entry_id, media_id, size_pct, placement, caption, position) VALUES (?, ?, ?, ?, ?, ?)');
    (doc.images ?? []).forEach((im, i) => {
      if (this.db.prepare('SELECT 1 FROM media WHERE id = ?').get(im.mediaId)) insImg.run(id, im.mediaId, im.sizePct, im.align, im.caption, i);
    });
  }

  private indexEntry(doc: EntryDoc): void {
    this.db.prepare('DELETE FROM search_fts WHERE entry_id = ?').run(doc.id);
    const tr = doc.senses.flatMap((s) => s.translations.map((t) => t.text)).join(' ');
    const ex = doc.senses.flatMap((s) => s.examples.flatMap((x) => Object.values(x.texts))).join(' ');
    this.db.prepare('INSERT INTO search_fts (entry_id, headword, translations, examples) VALUES (?, ?, ?, ?)')
      .run(doc.id, searchNormalize(doc.headword), searchNormalize(tr), searchNormalize(ex));
  }

  /** Soft-delete: the entry disappears from the list; references to it become broken. */
  deleteEntry(id: string, author?: string): void {
    this.tx(() => {
      const before = this.getEntry(id);
      if (!before) return;
      this.db.prepare('UPDATE entries SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now(), now(), id);
      this.db.prepare('DELETE FROM search_fts WHERE entry_id = ?').run(id);
      this.log('delete', id, before, null, author);
    });
  }

  private log(op: string, rowId: string, before: EntryDoc | null, after: EntryDoc | null, author?: string): void {
    this.db.prepare('INSERT INTO change_log (ts, author, table_name, row_id, op, before, after) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(now(), author ?? null, 'entries', rowId, op, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
  }

  // ───────────────────────── search ─────────────────────────

  /** Ids of matching entries, in dictionary order. An empty text matches everything. */
  search(q: SearchQuery): string[] {
    const text = searchNormalize(q.text);
    // 'ai' = entries carrying the AI flag (AI suggestions accepted but not yet reviewed by a person).
    const statusSql = q.status === 'all' ? '' : q.status === 'ai' ? 'AND e.ai_flag = 1' : 'AND e.status = :status';
    const params: Record<string, SQLInputValue> = q.status === 'all' || q.status === 'ai' ? {} : { status: q.status };
    const order = 'ORDER BY e.sort_key, COALESCE(e.homonym_no, 0)';

    if (!text) {
      return (this.db.prepare(`SELECT e.id FROM entries e WHERE e.deleted_at IS NULL ${statusSql} ${order}`).all(params) as Row[])
        .map((r) => String(r.id));
    }

    const conds: string[] = [];
    if (q.scope === 'root') {
      conds.push('e.root_plain LIKE :root');
      params.root = `${normalizeRoot(q.text)}%`;
    } else {
      if (q.scope === 'all' || q.scope === 'headword') {
        conds.push("e.headword_plain LIKE :like ESCAPE '\\'");
        params.like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      }
      if (q.scope === 'all' || q.scope === 'translation') {
        const tokens = text.split(' ').filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"*`);
        if (tokens.length) {
          conds.push('e.id IN (SELECT entry_id FROM search_fts WHERE search_fts MATCH :fts)');
          params.fts = `{translations examples} : (${tokens.join(' AND ')})`;
        }
      }
    }
    if (!conds.length) return [];
    const sql = `SELECT e.id FROM entries e WHERE e.deleted_at IS NULL ${statusSql} AND (${conds.join(' OR ')}) ${order}`;
    return (this.db.prepare(sql).all(params) as Row[]).map((r) => String(r.id));
  }

  /** Entries whose headword starts with the text (for the cross-reference picker). */
  suggestTargets(text: string, limit = 12): { id: string; headword: string; homonymNo: number | null }[] {
    const t = searchNormalize(text);
    if (!t) return [];
    return (this.db.prepare(`SELECT id, headword, homonym_no FROM entries WHERE deleted_at IS NULL AND headword_plain LIKE ? ESCAPE '\\'
                             ORDER BY (headword_plain = ?) DESC, sort_key LIMIT ?`)
      .all(`${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`, t, limit) as Row[])
      .map((r) => ({ id: String(r.id), headword: String(r.headword), homonymNo: r.homonym_no == null ? null : Number(r.homonym_no) }));
  }

  // ───────────────────────── bulk loading (export) ─────────────────────────

  /**
   * Load complete entries in dictionary order with a handful of queries
   * (instead of several per entry). `ids` restricts the result; null = all.
   */
  loadAllEntries(ids: string[] | null = null): EntryDoc[] {
    const only = ids ? new Set(ids) : null;
    const rows = (this.db.prepare('SELECT * FROM entries WHERE deleted_at IS NULL ORDER BY sort_key, COALESCE(homonym_no, 0)').all() as Row[])
      .filter((r) => !only || only.has(String(r.id)));
    const group = <T,>(list: T[], key: (x: T) => string) => {
      const m = new Map<string, T[]>();
      for (const x of list) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
      return m;
    };
    const fields = group(this.db.prepare('SELECT owner_id, field_key, value FROM field_values').all() as Row[], (r) => String(r.owner_id));
    const senses = group(this.db.prepare('SELECT * FROM senses ORDER BY position').all() as Row[], (r) => String(r.entry_id));
    const trs = group(this.db.prepare('SELECT id, sense_id, lang, text FROM translations ORDER BY position').all() as Row[], (r) => String(r.sense_id));
    const exs = group(this.db.prepare('SELECT id, sense_id FROM examples ORDER BY position').all() as Row[], (r) => String(r.sense_id));
    const exTexts = group(this.db.prepare('SELECT example_id, lang, text FROM example_texts').all() as Row[], (r) => String(r.example_id));
    const rels = group(this.db.prepare(`SELECT r.id, r.from_entry, r.type, r.to_entry, COALESCE(t.headword, r.to_text) AS to_text
      FROM relations r LEFT JOIN entries t ON t.id = r.to_entry ORDER BY r.position`).all() as Row[], (r) => String(r.from_entry));
    const notes = group(this.db.prepare('SELECT id, entry_id, text FROM footnotes ORDER BY position').all() as Row[], (r) => String(r.entry_id));
    const imgs = group(this.db.prepare('SELECT * FROM entry_images ORDER BY position').all() as Row[], (r) => String(r.entry_id));
    const fieldsOf = (owner: string) => Object.fromEntries((fields.get(owner) ?? []).map((f) => [String(f.field_key), String(f.value)]));

    return rows.map((e) => {
      const id = String(e.id);
      return {
        id,
        headword: String(e.headword),
        sortAs: String(e.sort_as),
        root: String(e.root),
        homonymNo: e.homonym_no == null ? null : Number(e.homonym_no),
        status: e.status as EntryStatus,
        aiFlag: Boolean(e.ai_flag),
        fields: fieldsOf(id),
        senses: (senses.get(id) ?? []).map((s) => {
          const sid = String(s.id);
          return {
            id: sid,
            definition: String(s.definition),
            translations: (trs.get(sid) ?? []).map((t) => ({ id: String(t.id), lang: String(t.lang), text: String(t.text) })),
            examples: (exs.get(sid) ?? []).map((x) => ({
              id: String(x.id),
              texts: Object.fromEntries((exTexts.get(String(x.id)) ?? []).map((t) => [String(t.lang), String(t.text)])),
            })),
            fields: fieldsOf(sid),
          };
        }),
        relations: (rels.get(id) ?? []).map((r) => ({
          id: String(r.id), type: r.type as RelationType, toEntryId: r.to_entry == null ? null : String(r.to_entry), toText: String(r.to_text),
        })),
        footnotes: (notes.get(id) ?? []).map((f) => ({ id: String(f.id), text: String(f.text) })),
        images: (imgs.get(id) ?? []).map(imageFromRow),
        chapter: String(e.chapter),
        createdAt: String(e.created_at),
        updatedAt: String(e.updated_at),
      };
    });
  }

  /** Chapter of each live entry, in dictionary order (for range selection in exports). */
  chapters(): string[] {
    return (this.db.prepare(`SELECT chapter, MIN(sort_key) AS k FROM entries WHERE deleted_at IS NULL GROUP BY chapter ORDER BY k`).all() as Row[])
      .map((r) => String(r.chapter));
  }

  // ───────────────────────── layout & publication ─────────────────────────

  private metaJson<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined;
    return row ? (JSON.parse(String(row.value)) as T) : null;
  }

  private setMetaJson(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }

  get layout(): LayoutSettings {
    return mergeLayout(this.metaJson<Partial<LayoutSettings>>('layout'), this.collation.lang);
  }

  saveLayout(l: LayoutSettings): void { this.setMetaJson('layout', l); }

  get frontMatter(): FrontMatter {
    return mergeFrontMatter(this.metaJson<Partial<FrontMatter>>('frontMatter'), this.settings.title, this.settings.author);
  }

  saveFrontMatter(f: FrontMatter): void { this.setMetaJson('frontMatter', f); }

  // ───────────────────────── media ─────────────────────────

  /** Store an image once (deduplicated by content hash) and return its info. */
  addMedia(data: Uint8Array, mime: string, width: number, height: number): MediaInfo {
    const sha = createHash('sha256').update(data).digest('hex');
    const existing = this.db.prepare('SELECT id, mime, width, height FROM media WHERE sha256 = ?').get(sha) as Row | undefined;
    if (existing) return { id: String(existing.id), mime: String(existing.mime), width: Number(existing.width), height: Number(existing.height) };
    const id = newId();
    this.db.prepare('INSERT INTO media (id, sha256, mime, width, height, data) VALUES (?, ?, ?, ?, ?, ?)').run(id, sha, mime, width, height, data);
    return { id, mime, width, height };
  }

  getMedia(id: string): (MediaInfo & { data: Uint8Array }) | null {
    const r = this.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Row | undefined;
    if (!r) return null;
    return { id, mime: String(r.mime), width: Number(r.width), height: Number(r.height), data: r.data as Uint8Array };
  }

  mediaInfo(id: string): MediaInfo | null {
    const r = this.db.prepare('SELECT id, mime, width, height FROM media WHERE id = ?').get(id) as Row | undefined;
    return r ? { id, mime: String(r.mime), width: Number(r.width), height: Number(r.height) } : null;
  }

  // ───────────────────────── fonts ─────────────────────────

  /**
   * Import a font file (TTF, OTF or WOFF; WOFF is unpacked to TTF/OTF so it
   * can also be embedded in Word). Identical files are stored once.
   * Throws FontError for unsupported or broken files.
   */
  addFont(file: Uint8Array): FontFaceInfo {
    const data = fontKind(file) === 'woff' ? woffToSfnt(file, (d) => new Uint8Array(inflateSync(d))) : file;
    const info = readFontInfo(data);
    const sha = createHash('sha256').update(data).digest('hex');
    const existing = this.db.prepare('SELECT id FROM fonts WHERE sha256 = ?').get(sha) as Row | undefined;
    if (existing) return this.fontInfo(String(existing.id))!;
    const id = newId();
    const meta = {
      subfamily: info.subfamily, embeddable: info.embeddable, copyright: info.copyright,
      scripts: info.scripts, fsType: info.fsType, glyphCount: info.glyphCount,
    };
    this.db.prepare(`INSERT INTO fonts (id, family, style, weight, format, sha256, data, license, info)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, info.family, info.italic ? 'italic' : 'normal', info.weight, info.format, sha, data, info.license, JSON.stringify(meta));
    return this.fontInfo(id)!;
  }

  private fontFromRow(r: Row): FontFaceInfo {
    const meta = JSON.parse(String(r.info ?? '{}')) as Partial<FontFaceInfo>;
    return {
      id: String(r.id), family: String(r.family), subfamily: meta.subfamily ?? '', weight: Number(r.weight),
      style: r.style === 'italic' ? 'italic' : 'normal', format: r.format === 'otf' ? 'otf' : 'ttf',
      embeddable: meta.embeddable !== false, license: String(r.license ?? ''), copyright: meta.copyright ?? '',
      scripts: meta.scripts ?? { arabic: false, latin: false }, size: Number(r.size ?? 0),
    };
  }

  listFonts(): FontFaceInfo[] {
    return (this.db.prepare('SELECT id, family, style, weight, format, license, info, length(data) AS size FROM fonts ORDER BY family, weight, style')
      .all() as Row[]).map((r) => this.fontFromRow(r));
  }

  fontInfo(id: string): FontFaceInfo | null {
    const r = this.db.prepare('SELECT id, family, style, weight, format, license, info, length(data) AS size FROM fonts WHERE id = ?').get(id) as Row | undefined;
    return r ? this.fontFromRow(r) : null;
  }

  fontData(id: string): { info: FontFaceInfo; data: Uint8Array } | null {
    const info = this.fontInfo(id);
    if (!info) return null;
    const r = this.db.prepare('SELECT data FROM fonts WHERE id = ?').get(id) as Row;
    return { info, data: r.data as Uint8Array };
  }

  deleteFont(id: string): void { this.db.prepare('DELETE FROM fonts WHERE id = ?').run(id); }

  /** Characters of `text` that an imported face cannot display. */
  fontMissing(id: string, text: string): string[] {
    const f = this.fontData(id);
    return f ? missingChars(f.data, text) : [];
  }

  // ───────────────────────── cover & user templates ─────────────────────────

  get cover(): CoverSettings { return mergeCover(this.metaJson<Partial<CoverSettings>>('cover')); }

  saveCover(c: CoverSettings): void { this.setMetaJson('cover', c); }

  listTemplates(kind: 'interior' | 'cover'): UserTemplate[] {
    return (this.db.prepare('SELECT id, kind, name, data FROM user_templates WHERE kind = ? ORDER BY name').all(kind) as Row[])
      .map((r) => ({ id: String(r.id), kind, name: String(r.name), data: JSON.parse(String(r.data)) as unknown }));
  }

  saveTemplate(t: Omit<UserTemplate, 'id'> & { id?: string }): UserTemplate {
    const id = t.id ?? newId();
    this.db.prepare('INSERT INTO user_templates (id, kind, name, data) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data')
      .run(id, t.kind, t.name, JSON.stringify(t.data));
    return { ...t, id };
  }

  deleteTemplate(id: string): void { this.db.prepare('DELETE FROM user_templates WHERE id = ?').run(id); }

  // ───────────────────────── AI suggestions ─────────────────────────

  /** Store a suggestion for later review; `base` is the entry's updatedAt when it was made. */
  addSuggestion(entryId: string, proposal: Proposal, provider: string, model: string, base: string): string {
    const id = newId();
    this.db.prepare(`INSERT INTO ai_suggestions (id, entry_id, task, target, proposal, provider, model, state, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`).run(id, entryId, proposal.task, base, JSON.stringify(proposal), provider, model, now());
    return id;
  }

  listSuggestions(): AiSuggestion[] {
    return (this.db.prepare(`SELECT s.*, e.headword, e.updated_at AS entry_updated FROM ai_suggestions s
                             JOIN entries e ON e.id = s.entry_id AND e.deleted_at IS NULL
                             WHERE s.state = 'pending' ORDER BY e.sort_key, s.created_at`).all() as Row[])
      .map((r) => ({
        id: String(r.id), entryId: String(r.entry_id), headword: String(r.headword), task: String(r.task) as AiTask,
        proposal: JSON.parse(String(r.proposal)) as Proposal, provider: String(r.provider ?? ''), model: String(r.model ?? ''),
        createdAt: String(r.created_at), stale: String(r.entry_updated) !== String(r.target),
      }));
  }

  getSuggestion(id: string): AiSuggestion | null {
    return this.listSuggestions().find((s) => s.id === id) ?? null;
  }

  setSuggestionState(id: string, state: 'accepted' | 'rejected' | 'edited'): void {
    this.db.prepare('UPDATE ai_suggestions SET state = ? WHERE id = ?').run(state, id);
  }

  pendingSuggestionCount(): number {
    return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM ai_suggestions s JOIN entries e ON e.id = s.entry_id AND e.deleted_at IS NULL
                                    WHERE s.state = 'pending'`).get() as Row).n);
  }

  // ───────────────────────── backups & sharing ─────────────────────────

  /** A consistent copy of the whole project file (works while it is open). */
  backupTo(file: string): void {
    this.db.prepare('VACUUM INTO ?').run(file);
  }

  /** Highest change-log id: tells whether anything changed since the last backup. */
  lastChangeId(): number {
    return Number((this.db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM change_log').get() as Row).n);
  }

  /** Stable identity of this project, kept by its shared copies. */
  get uid(): string {
    let uid = this.metaJson<string>('uid');
    if (!uid) { uid = newId(); this.setMetaJson('uid', uid); }
    return uid;
  }

  /** Where this file came from, if it is a shared copy: the source project and the moment of sharing. */
  get syncFrom(): { uid: string; ts: string } | null { return this.metaJson<{ uid: string; ts: string }>('sync_from'); }
  set syncFrom(v: { uid: string; ts: string } | null) { this.setMetaJson('sync_from', v); }

  /** Every entry including deleted ones, for merging. */
  allEntriesForMerge(): { doc: EntryDoc; deleted: boolean }[] {
    return (this.db.prepare('SELECT id, deleted_at FROM entries').all() as Row[])
      .map((r) => ({ doc: this.getEntry(String(r.id), true)!, deleted: r.deleted_at !== null }))
      .filter((x) => x.doc);
  }

  // ───────────────────────── history ─────────────────────────

  /** Saved versions of one entry, newest first (from the change log). */
  entryHistory(id: string, limit = 200): EntryVersion[] {
    return (this.db.prepare(`SELECT id, ts, author, op, after FROM change_log WHERE table_name = 'entries' AND row_id = ?
                             ORDER BY id DESC LIMIT ?`).all(id, limit) as Row[])
      .map((r) => ({ id: Number(r.id), ts: String(r.ts), author: r.author ? String(r.author) : '', op: String(r.op) as EntryVersion['op'],
        doc: r.after ? JSON.parse(String(r.after)) as EntryDoc : null }));
  }

  /** Deleted entries (recycle bin), most recently deleted first. */
  deletedEntries(): { id: string; headword: string; deletedAt: string }[] {
    return (this.db.prepare('SELECT id, headword, deleted_at FROM entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all() as Row[])
      .map((r) => ({ id: String(r.id), headword: String(r.headword), deletedAt: String(r.deleted_at) }));
  }

  // ───────────────────────── quality & stats ─────────────────────────

  quality(): QualityIssue[] {
    const issues: QualityIssue[] = [];
    const targets = this.settings.languages.filter((l) => l.role === 'target').map((l) => l.code);

    // Same normalized headword without distinguishing homonym numbers.
    const dups = this.db.prepare(`
      SELECT e.id, e.headword, e.headword_plain FROM entries e
      WHERE e.deleted_at IS NULL AND e.headword_plain IN (
        SELECT headword_plain FROM entries WHERE deleted_at IS NULL GROUP BY headword_plain
        HAVING COUNT(*) > 1 AND COUNT(DISTINCT COALESCE(homonym_no, -1)) < COUNT(*))
      ORDER BY e.sort_key`).all() as Row[];
    for (const d of dups) issues.push({ kind: 'duplicate', entryId: String(d.id), headword: String(d.headword), detail: String(d.headword_plain) });

    const broken = this.db.prepare(`
      SELECT e.id, e.headword, r.to_text FROM relations r
      JOIN entries e ON e.id = r.from_entry AND e.deleted_at IS NULL
      LEFT JOIN entries t ON t.id = r.to_entry
      WHERE r.to_entry IS NULL OR t.deleted_at IS NOT NULL
      ORDER BY e.sort_key`).all() as Row[];
    for (const b of broken) issues.push({ kind: 'broken-reference', entryId: String(b.id), headword: String(b.headword), detail: String(b.to_text) });

    for (const lang of targets) {
      const missing = this.db.prepare(`
        SELECT e.id, e.headword FROM entries e WHERE e.deleted_at IS NULL AND EXISTS (
          SELECT 1 FROM senses s WHERE s.entry_id = e.id AND NOT EXISTS (
            SELECT 1 FROM translations t WHERE t.sense_id = s.id AND t.lang = ? AND t.text <> ''))
        ORDER BY e.sort_key`).all(lang) as Row[];
      for (const m of missing) issues.push({ kind: 'missing-translation', entryId: String(m.id), headword: String(m.headword), detail: lang });
    }

    const noSense = this.db.prepare(`SELECT e.id, e.headword FROM entries e WHERE e.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM senses s WHERE s.entry_id = e.id) ORDER BY e.sort_key`).all() as Row[];
    for (const m of noSense) issues.push({ kind: 'empty-sense', entryId: String(m.id), headword: String(m.headword), detail: '' });

    if (this.settings.sortMode === 'root') {
      const noRoot = this.db.prepare(`SELECT id, headword FROM entries WHERE deleted_at IS NULL AND root_plain = '' ORDER BY sort_key`).all() as Row[];
      for (const m of noRoot) issues.push({ kind: 'missing-root', entryId: String(m.id), headword: String(m.headword), detail: '' });
    }
    return issues;
  }

  stats(): ProjectStats {
    const zero = (): Record<EntryStatus, number> => ({ draft: 0, review: 0, approved: 0 });
    const byStatus = zero();
    const chapters = new Map<string, { chapter: string; count: number; byStatus: Record<EntryStatus, number>; k: string }>();
    for (const r of this.db.prepare(`SELECT chapter, status, COUNT(*) AS n, MIN(sort_key) AS k FROM entries WHERE deleted_at IS NULL
                                     GROUP BY chapter, status`).all() as Row[]) {
      const st = r.status as EntryStatus;
      const n = Number(r.n);
      byStatus[st] += n;
      const c = chapters.get(String(r.chapter)) ?? { chapter: String(r.chapter), count: 0, byStatus: zero(), k: String(r.k) };
      c.count += n; c.byStatus[st] += n; if (String(r.k) < c.k) c.k = String(r.k);
      chapters.set(c.chapter, c);
    }
    const byChapter = [...chapters.values()].sort((a, b) => (a.k < b.k ? -1 : 1)).map(({ k: _k, ...c }) => c);

    const live = 'JOIN entries e ON e.id = s.entry_id AND e.deleted_at IS NULL';
    const senses = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM senses s ${live}`).get() as Row).n);
    const translated: Record<string, number> = {};
    for (const r of this.db.prepare(`SELECT t.lang, COUNT(DISTINCT t.sense_id) AS n FROM translations t JOIN senses s ON s.id = t.sense_id ${live}
                                     WHERE t.text <> '' GROUP BY t.lang`).all() as Row[]) translated[String(r.lang)] = Number(r.n);
    for (const l of this.settings.languages) if (l.role === 'target' && !(l.code in translated)) translated[l.code] = 0;

    const domains = new Map<string, number>();
    let withDomain = 0;
    for (const r of this.db.prepare(`SELECT v.value FROM field_values v JOIN entries e ON e.id = v.entry_id AND e.deleted_at IS NULL
                                     WHERE v.field_key = 'domain' AND v.value <> '' AND v.value <> '[]'`).all() as Row[]) {
      let codes: string[] = [];
      try { const v = JSON.parse(String(r.value)) as unknown; codes = Array.isArray(v) ? v.map(String) : [String(v)]; } catch { codes = [String(r.value)]; }
      if (codes.length) withDomain++;
      for (const c of codes) domains.set(c, (domains.get(c) ?? 0) + 1);
    }
    const byDomain = [...domains].map(([domain, count]) => ({ domain, count })).sort((a, b) => b.count - a.count);
    if (senses > withDomain) byDomain.push({ domain: '', count: senses - withDomain });

    const aiFlagged = Number((this.db.prepare('SELECT COUNT(*) AS n FROM entries WHERE deleted_at IS NULL AND ai_flag = 1').get() as Row).n);
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const activity = (this.db.prepare(`SELECT substr(ts, 1, 10) AS day, COUNT(DISTINCT row_id) AS n FROM change_log WHERE ts >= ?
                                       GROUP BY day ORDER BY day`).all(since) as Row[]).map((r) => ({ day: String(r.day), count: Number(r.n) }));
    return {
      total: byStatus.draft + byStatus.review + byStatus.approved, byStatus, byChapter, byDomain, senses, translated,
      aiFlagged, aiPending: this.pendingSuggestionCount(), activity,
    };
  }

}

function imageFromRow(r: Row): EntryImage {
  const align = String(r.placement);
  return {
    mediaId: String(r.media_id),
    sizePct: Number(r.size_pct),
    align: align === 'start' || align === 'end' ? align : 'center',
    caption: String(r.caption),
  };
}
