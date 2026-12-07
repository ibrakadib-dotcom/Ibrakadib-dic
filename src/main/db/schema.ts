/**
 * SQLite schema of a .lexproj file, applied as numbered migrations.
 * A project is one self-contained SQLite database: entries, images, fonts,
 * templates and history all live in the same file.
 */

export const MIGRATIONS: string[] = [
  /* v1 */ `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);

  CREATE TABLE languages (
    code TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('source','target')),
    position INTEGER NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('rtl','ltr'))
  );

  CREATE TABLE field_defs (
    id TEXT PRIMARY KEY,
    key TEXT UNIQUE NOT NULL,
    label_ar TEXT NOT NULL, label_fr TEXT NOT NULL, label_en TEXT NOT NULL,
    type TEXT NOT NULL,
    options TEXT NOT NULL DEFAULT '[]',
    level TEXT NOT NULL CHECK (level IN ('entry','sense')),
    is_builtin INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE entries (
    id TEXT PRIMARY KEY,
    headword TEXT NOT NULL,
    headword_plain TEXT NOT NULL,
    sort_as TEXT NOT NULL DEFAULT '',
    sort_key TEXT NOT NULL,
    chapter TEXT NOT NULL,
    root TEXT NOT NULL DEFAULT '',
    root_plain TEXT NOT NULL DEFAULT '',
    homonym_no INTEGER,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','approved')),
    ai_flag INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    deleted_at TEXT
  );
  CREATE INDEX idx_entries_sort ON entries(deleted_at, sort_key, homonym_no);
  CREATE INDEX idx_entries_plain ON entries(headword_plain);
  CREATE INDEX idx_entries_root ON entries(root_plain);
  CREATE INDEX idx_entries_status ON entries(status);

  CREATE TABLE senses (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    definition TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_senses_entry ON senses(entry_id, position);

  CREATE TABLE translations (
    id TEXT PRIMARY KEY,
    sense_id TEXT NOT NULL REFERENCES senses(id) ON DELETE CASCADE,
    lang TEXT NOT NULL,
    text TEXT NOT NULL,
    text_plain TEXT NOT NULL,
    position INTEGER NOT NULL
  );
  CREATE INDEX idx_translations_sense ON translations(sense_id, position);
  CREATE INDEX idx_translations_plain ON translations(lang, text_plain);

  CREATE TABLE examples (
    id TEXT PRIMARY KEY,
    sense_id TEXT NOT NULL REFERENCES senses(id) ON DELETE CASCADE,
    position INTEGER NOT NULL
  );
  CREATE TABLE example_texts (
    example_id TEXT NOT NULL REFERENCES examples(id) ON DELETE CASCADE,
    lang TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (example_id, lang)
  );

  CREATE TABLE field_values (
    owner_id TEXT NOT NULL,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    field_key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (owner_id, field_key)
  );
  CREATE INDEX idx_field_values_entry ON field_values(entry_id);

  CREATE TABLE relations (
    id TEXT PRIMARY KEY,
    from_entry TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    to_entry TEXT REFERENCES entries(id) ON DELETE SET NULL,
    to_text TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL CHECK (type IN ('synonym','antonym','see','compare')),
    position INTEGER NOT NULL
  );
  CREATE INDEX idx_relations_from ON relations(from_entry);
  CREATE INDEX idx_relations_to ON relations(to_entry);

  CREATE TABLE footnotes (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    anchor TEXT,
    text TEXT NOT NULL,
    position INTEGER NOT NULL
  );

  CREATE TABLE media (
    id TEXT PRIMARY KEY,
    sha256 TEXT UNIQUE NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER, height INTEGER,
    data BLOB NOT NULL
  );
  CREATE TABLE entry_images (
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    media_id TEXT NOT NULL REFERENCES media(id),
    size_pct INTEGER NOT NULL DEFAULT 100,
    placement TEXT NOT NULL DEFAULT 'inline',
    caption TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL
  );

  CREATE TABLE fonts (
    id TEXT PRIMARY KEY, family TEXT NOT NULL, style TEXT, weight INTEGER,
    format TEXT, sha256 TEXT UNIQUE, data BLOB NOT NULL, license TEXT
  );
  CREATE TABLE text_styles (key TEXT PRIMARY KEY, props TEXT NOT NULL);
  CREATE TABLE layout (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
  CREATE TABLE front_matter (id TEXT PRIMARY KEY, kind TEXT NOT NULL, position INTEGER NOT NULL, content TEXT NOT NULL);
  CREATE TABLE cover (id INTEGER PRIMARY KEY CHECK (id = 1), template TEXT, props TEXT);
  CREATE TABLE user_templates (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL);

  CREATE TABLE change_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    author TEXT,
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    op TEXT NOT NULL CHECK (op IN ('insert','update','delete','restore')),
    before TEXT,
    after TEXT
  );
  CREATE INDEX idx_change_log_row ON change_log(row_id, id);
  CREATE TABLE snapshots (id TEXT PRIMARY KEY, ts TEXT NOT NULL, label TEXT NOT NULL, change_log_id INTEGER);

  CREATE TABLE ai_suggestions (
    id TEXT PRIMARY KEY,
    entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,
    task TEXT NOT NULL,
    target TEXT,
    proposal TEXT NOT NULL,
    provider TEXT, model TEXT,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','rejected','edited')),
    created_at TEXT NOT NULL
  );

  -- Pre-normalized text (diacritics, hamza, accents folded in JS) for full-text search.
  CREATE VIRTUAL TABLE search_fts USING fts5(
    entry_id UNINDEXED, headword, translations, examples,
    tokenize = 'unicode61 remove_diacritics 0'
  );
  `,

  /* v2: font metadata (names, coverage, embedding rights) as JSON */ `
  ALTER TABLE fonts ADD COLUMN info TEXT;
  `,
];
