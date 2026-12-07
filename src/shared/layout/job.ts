/** Data passed between the UI, the main process and the hidden print window. */
import type { EntryDoc, FieldDef, MediaInfo, ProjectSettings } from '../types';
import type { FrontMatter, LayoutSettings } from './settings';
import type { CoverSettings } from './cover';
import type { FontFaceInfo } from '../fonts/registry';

/** 'cover' = the cover wrap (back, spine, front) as a one-page PDF. */
export type ExportFormat = 'pdf' | 'docx' | 'cover';

export interface ExportOptions {
  format: ExportFormat;
  /** Chapters to include; empty = all. */
  chapters: string[];
  /** Only approved entries. */
  approvedOnly: boolean;
  /** Include front matter and back matter (indexes). */
  includeFrontMatter: boolean;
  includeIndexes: boolean;
  /** PDF only: crop marks and bleed for the printer. */
  cropMarks: boolean;
  bleed: number;
}

export interface PrintJob {
  settings: ProjectSettings;
  fields: FieldDef[];
  layout: LayoutSettings;
  frontMatter: FrontMatter;
  entries: EntryDoc[];
  media: MediaInfo[];
  /** Imported font faces the print window must load. */
  fonts: FontFaceInfo[];
  cover: CoverSettings;
  options: ExportOptions;
}

export interface PrintResult {
  ok: boolean;
  error?: string;
  pages: number;
  /** Page size of the PDF sheet in mm (trim + bleed + marks). */
  sheet: { width: number; height: number };
  /** Cover export: interior pages and spine width used. */
  cover?: { pages: number; spine: number };
}

export interface ExportResult { path: string; pages: number; format: ExportFormat; cover?: { pages: number; spine: number } }
