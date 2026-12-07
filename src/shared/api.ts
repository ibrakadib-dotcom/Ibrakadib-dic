/**
 * The API the main process exposes to the UI (window.lex).
 * Every method maps 1:1 to an IPC channel of the same name.
 */
import type {
  EntryDoc, EntrySummary, FieldDef, ProjectInfo, ProjectSettings, ProjectStats, QualityIssue, SearchQuery,
} from './types';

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

  // entries
  'entries:list': () => Promise<EntrySummary[]>;
  'entries:get': (id: string) => Promise<EntryDoc | null>;
  'entries:getMany': (ids: string[]) => Promise<EntryDoc[]>;
  'entries:save': (doc: EntryDoc) => Promise<EntryDoc>;
  'entries:delete': (id: string) => Promise<void>;
  'entries:search': (q: SearchQuery) => Promise<string[]>;
  'entries:suggestTargets': (text: string) => Promise<{ id: string; headword: string; homonymNo: number | null }[]>;

  // app
  'app:setTitle': (title: string) => Promise<void>;
  /** The UI has saved pending edits; the window may close now. */
  'app:closeReady': () => Promise<void>;
}

export type LexChannel = keyof LexApi;

/** Events pushed from the main process (menu commands, file-open requests). */
export type LexEvent =
  | { type: 'menu'; command: string }
  | { type: 'project-opened'; info: ProjectInfo };

export interface LexBridge {
  invoke<C extends LexChannel>(channel: C, ...args: Parameters<LexApi[C]>): ReturnType<LexApi[C]>;
  on(listener: (e: LexEvent) => void): () => void;
  platform: string;
}
