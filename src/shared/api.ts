/**
 * The API the main process exposes to the UI (window.lex).
 * Every method maps 1:1 to an IPC channel of the same name.
 */
import type {
  EntryDoc, EntrySummary, FieldDef, MediaInfo, ProjectInfo, ProjectSettings, ProjectStats, QualityIssue, SearchQuery,
} from './types';
import type { FrontMatter, LayoutSettings } from './layout/settings';
import type { ExportOptions, ExportResult, PrintJob, PrintResult } from './layout/job';
import type { CoverSettings } from './layout/cover';
import type { FontFaceInfo } from './fonts/registry';
import type { UserTemplate } from './types';
import type { ImportSource } from './import/readers';
import type { CommitRequest, CommitResult, EntryChange } from './import/mapping';
import type { AiTask, Change, Proposal } from './ai/tasks';
import type { AiBatchProgress, AiFailure, AiRunOptions, AiSettings, AiSettingsInput, AiSuggestion } from './ai/settings';
import type { MergeItem, MergePlan } from './merge';
import type { EntryVersion } from './types';

/** A backup copy of the project in the user's data folder. */
export interface BackupInfo { file: string; ts: string; label: string; size: number }

export interface RecentProject { path: string; title: string; openedAt: string }

export interface LexApi {
  // project lifecycle
  'project:new': (settings: Partial<ProjectSettings>) => Promise<ProjectInfo | null>;
  'project:open': (path?: string) => Promise<ProjectInfo | null>;
  'project:close': () => Promise<void>;
  'project:current': () => Promise<ProjectInfo | null>;
  'project:recent': () => Promise<RecentProject[]>;
  'project:updateSettings': (settings: ProjectSettings) => Promise<ProjectInfo>;
  'project:saveFields': (fields: FieldDef[]) => Promise<ProjectInfo>;
  'project:stats': () => Promise<ProjectStats>;
  'project:quality': () => Promise<QualityIssue[]>;
  'project:saveLayout': (layout: LayoutSettings) => Promise<ProjectInfo>;
  'project:saveFrontMatter': (fm: FrontMatter) => Promise<ProjectInfo>;
  'project:chapters': () => Promise<string[]>;

  // entries
  'entries:list': () => Promise<EntrySummary[]>;
  'entries:get': (id: string) => Promise<EntryDoc | null>;
  'entries:getMany': (ids: string[]) => Promise<EntryDoc[]>;
  'entries:save': (doc: EntryDoc) => Promise<EntryDoc>;
  'entries:delete': (id: string) => Promise<void>;
  'entries:search': (q: SearchQuery) => Promise<string[]>;
  'entries:loadAll': (ids: string[] | null) => Promise<EntryDoc[]>;
  /** Write several entry versions at once (null = delete): undo/redo of imports and bulk edits. */
  'entries:applyMany': (items: { id: string; doc: EntryDoc | null }[]) => Promise<void>;
  /** Save many edited entries in one transaction; returns the changes for undo. */
  'entries:saveMany': (docs: EntryDoc[]) => Promise<EntryChange[]>;
  'entries:suggestTargets': (text: string) => Promise<{ id: string; headword: string; homonymNo: number | null }[]>;

  // media (images stored inside the project file)
  'media:import': () => Promise<MediaInfo[]>;
  'media:info': (ids: string[]) => Promise<MediaInfo[]>;

  // fonts imported into the project
  /** Pick TTF/OTF/WOFF files and import them; failures are reported per file. */
  'fonts:import': () => Promise<{ info: ProjectInfo; added: FontFaceInfo[]; errors: { file: string; code: string; message: string }[] }>;
  'fonts:delete': (id: string) => Promise<ProjectInfo>;
  /** Characters of `text` an imported face lacks. */
  'fonts:missing': (id: string, text: string) => Promise<string[]>;

  // cover and templates
  'project:saveCover': (cover: CoverSettings) => Promise<ProjectInfo>;
  'templates:list': (kind: 'interior' | 'cover') => Promise<UserTemplate[]>;
  'templates:save': (t: Omit<UserTemplate, 'id'> & { id?: string }) => Promise<UserTemplate>;
  'templates:delete': (id: string) => Promise<void>;
  /** Save a user template to a .lextemplate file. */
  'templates:export': (id: string) => Promise<string | null>;
  /** Load .lextemplate files into the project; returns the imported templates and per-file errors. */
  'templates:import': (kind: 'interior' | 'cover') => Promise<{ added: UserTemplate[]; errors: string[] }>;

  // export
  'export:run': (opts: ExportOptions) => Promise<ExportResult | null>;
  // import
  /** Pick and read a CSV / Excel / Word file (path given in tests). */
  'import:open': (path?: string) => Promise<ImportSource | { error: string; code: string } | null>;
  'import:commit': (req: CommitRequest) => Promise<{ result: CommitResult; info: ProjectInfo }>;

  // AI (keys stay in the main process)
  'ai:settings': () => Promise<AiSettings>;
  'ai:saveSettings': (s: AiSettingsInput) => Promise<AiSettings>;
  /** Check the key/connection and list the models offered. */
  'ai:test': () => Promise<{ ok: true; models: string[] } | AiFailure>;
  /** One task on the entry being edited; nothing is saved. */
  'ai:run': (task: AiTask, doc: EntryDoc, opts: AiRunOptions) => Promise<Proposal | AiFailure>;
  /** A task over many entries; answers are stored as pending suggestions. Progress arrives as 'ai-progress' events. */
  'ai:batch': (task: AiTask, ids: string[], opts: AiRunOptions) => Promise<AiBatchProgress>;
  'ai:cancel': () => Promise<void>;
  'ai:suggestions': () => Promise<AiSuggestion[]>;
  /** Accept (changes kept) or reject (null) stored suggestions. */
  'ai:resolve': (items: { id: string; changes: Change[] | null }[]) => Promise<EntryChange[]>;
  /** Link new relations of an entry to existing entries with the same headword. */
  'ai:link': (doc: EntryDoc) => Promise<EntryDoc>;

  // history, backups, sharing
  'history:entry': (id: string) => Promise<EntryVersion[]>;
  'history:deleted': () => Promise<{ id: string; headword: string; deletedAt: string }[]>;
  'backup:list': () => Promise<BackupInfo[]>;
  'backup:now': (label: string) => Promise<BackupInfo>;
  /** Replace the project with a backup (the current state is backed up first). */
  'backup:restore': (file: string) => Promise<ProjectInfo>;
  'backup:reveal': () => Promise<void>;
  /** Save a copy for another editor; returns its path. */
  'share:export': () => Promise<string | null>;
  /** Pick another copy and compare it with this project (path given in tests). */
  'share:open': (path?: string) => Promise<(MergePlan & { file: string; title: string }) | { error: string } | null>;
  'share:apply': (items: MergeItem[]) => Promise<{ changes: EntryChange[]; info: ProjectInfo }>;

  /** Used by the hidden print window only. */
  'print:job': () => Promise<PrintJob | null>;
  'print:progress': (done: number, total: number) => Promise<void>;
  'print:done': (result: PrintResult) => Promise<void>;

  // app
  'app:setTitle': (title: string) => Promise<void>;
  /** The UI has saved pending edits; the window may close now. */
  'app:closeReady': () => Promise<void>;
  /** Show an exported file in the system file manager. */
  'app:reveal': (path: string) => Promise<void>;
}

export type LexChannel = keyof LexApi;

/** Events pushed from the main process (menu commands, file-open requests). */
export type LexEvent =
  | { type: 'menu'; command: string }
  | { type: 'project-opened'; info: ProjectInfo }
  | { type: 'ai-progress'; progress: AiBatchProgress }
  | { type: 'export-progress'; done: number; total: number; stage: 'layout' | 'pdf' | 'docx' };

export interface LexBridge {
  invoke<C extends LexChannel>(channel: C, ...args: Parameters<LexApi[C]>): ReturnType<LexApi[C]>;
  on(listener: (e: LexEvent) => void): () => void;
  platform: string;
}
