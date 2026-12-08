/** Domain model shared by the main process and the UI. */
import type { SortMode } from './lang/sortKey';
import type { HamzaMode, TaMarbutaMode } from './lang/arabic/collate';
import type { FrontMatter, LayoutSettings } from './layout/settings';
import type { CoverSettings } from './layout/cover';
import type { FontFaceInfo } from './fonts/registry';

export type EntryStatus = 'draft' | 'review' | 'approved';
export const ENTRY_STATUSES: EntryStatus[] = ['draft', 'review', 'approved'];

export type RelationType = 'synonym' | 'antonym' | 'see' | 'compare';
export const RELATION_TYPES: RelationType[] = ['synonym', 'antonym', 'see', 'compare'];

export type FieldType = 'text' | 'select' | 'multiselect' | 'number' | 'bool';
export type FieldLevel = 'entry' | 'sense';

export interface ProjectLanguage {
  code: string;            // 'ar' | 'fr' | 'en' | …
  role: 'source' | 'target';
  position: number;
}

export interface FieldDef {
  id: string;
  key: string;             // 'pattern', 'pos', … or 'custom_…'
  labels: { ar: string; fr: string; en: string };
  type: FieldType;
  options: string[];       // for select / multiselect
  level: FieldLevel;
  builtin: boolean;
  visible: boolean;
  position: number;
}

export interface ProjectSettings {
  title: string;
  author: string;
  languages: ProjectLanguage[];
  sortMode: SortMode;
  ignoreArticle: boolean;
  hamzaMode: HamzaMode;
  taMarbuta: TaMarbutaMode;
  backwardAccents: boolean;
  /** Whether the root field is shown in the editor. */
  showRoot: boolean;
}

export interface Translation { id: string; lang: string; text: string }

export interface Example {
  id: string;
  /** Example text per language code. */
  texts: Record<string, string>;
}

export interface Sense {
  id: string;
  definition: string;
  translations: Translation[];
  examples: Example[];
  fields: Record<string, string>;   // field key → value (JSON for multiselect)
}

export interface Relation {
  id: string;
  type: RelationType;
  toEntryId: string | null;
  /** Text shown if the target is missing; kept in sync with the target headword. */
  toText: string;
}

export interface Footnote { id: string; text: string }

/** An illustration attached to an entry (image bytes live in the media table). */
export interface EntryImage {
  mediaId: string;
  /** Width as a percentage of the column width. */
  sizePct: number;
  align: 'start' | 'center' | 'end';
  caption: string;
}

export interface MediaInfo { id: string; mime: string; width: number; height: number }

/** A complete entry as edited in the UI and saved as one unit. */
export interface EntryDoc {
  id: string;
  headword: string;
  sortAs: string;
  root: string;
  homonymNo: number | null;
  status: EntryStatus;
  aiFlag: boolean;
  fields: Record<string, string>;
  senses: Sense[];
  relations: Relation[];
  footnotes: Footnote[];
  images: EntryImage[];
  /** Chapter (باب) the entry is filed under; computed by the database, read-only. */
  chapter?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Lightweight row for the entry list. */
export interface EntrySummary {
  id: string;
  headword: string;
  homonymNo: number | null;
  chapter: string;
  status: EntryStatus;
  aiFlag: boolean;
  root: string;
  /** First translation of the first sense, for the list's second line. */
  gloss: string;
}

export interface SearchQuery {
  text: string;
  /** 'all' searches headwords and translations; 'root' matches the root only. */
  scope: 'all' | 'headword' | 'translation' | 'root';
  /** 'ai' = entries flagged by the AI and not yet reviewed. */
  status: EntryStatus | 'all' | 'ai';
}

export type QualityIssueKind =
  | 'duplicate'
  | 'broken-reference'
  | 'missing-translation'
  | 'empty-sense'
  | 'missing-root';

export interface QualityIssue {
  kind: QualityIssueKind;
  entryId: string;
  headword: string;
  detail: string;
}

export interface ProjectStats {
  total: number;
  byStatus: Record<EntryStatus, number>;
  byChapter: { chapter: string; count: number; byStatus: Record<EntryStatus, number> }[];
  /** Senses per domain code (a sense with several domains counts in each; '' = none). */
  byDomain: { domain: string; count: number }[];
  senses: number;
  /** Senses with a non-empty translation, per target language. */
  translated: Record<string, number>;
  /** Entries flagged by the AI and not yet reviewed, and suggestions waiting in the review queue. */
  aiFlagged: number;
  aiPending: number;
  /** Entries saved per day over the last 30 days (ISO date → count). */
  activity: { day: string; count: number }[];
}

export interface ProjectInfo {
  path: string;
  settings: ProjectSettings;
  fields: FieldDef[];
  layout: LayoutSettings;
  frontMatter: FrontMatter;
  cover: CoverSettings;
  /** Font faces imported into the project. */
  fonts: FontFaceInfo[];
}

export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function emptySense(targetLangs: string[]): Sense {
  return {
    id: newId(),
    definition: '',
    translations: targetLangs.map((lang) => ({ id: newId(), lang, text: '' })),
    examples: [],
    fields: {},
  };
}

export function emptyEntry(targetLangs: string[], headword = ''): EntryDoc {
  return {
    id: newId(),
    headword,
    sortAs: '',
    root: '',
    homonymNo: null,
    status: 'draft',
    aiFlag: false,
    fields: {},
    senses: [emptySense(targetLangs)],
    relations: [],
    footnotes: [],
    images: [],
  };
}

export function targetLanguages(settings: ProjectSettings): string[] {
  return settings.languages.filter((l) => l.role === 'target').sort((a, b) => a.position - b.position).map((l) => l.code);
}

export function sourceLanguage(settings: ProjectSettings): string {
  return settings.languages.find((l) => l.role === 'source')?.code ?? 'ar';
}

/** One saved version of an entry (from the change log). doc = null for a deletion. */
export interface EntryVersion { id: number; ts: string; author: string; op: 'insert' | 'update' | 'delete' | 'restore'; doc: EntryDoc | null }

/** A layout or cover template saved by the user in the project file. */
export interface UserTemplate { id: string; kind: 'interior' | 'cover'; name: string; data: unknown }
