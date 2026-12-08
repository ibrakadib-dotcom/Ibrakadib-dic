/**
 * Page layout and publication settings of a project.
 * All lengths are in millimetres, font sizes in points.
 */
import type { NumeralStyle } from '../lang/numerals';
import { scriptOf } from '../lang/sortKey';

export type PagePreset = 'A4' | 'A5' | 'B5' | 'Letter' | 'Royal' | 'A6' | 'Crown' | 'custom';

export const PAGE_PRESETS: Record<Exclude<PagePreset, 'custom'>, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A5: { width: 148, height: 210 },
  B5: { width: 176, height: 250 },
  Letter: { width: 215.9, height: 279.4 },
  Royal: { width: 156, height: 234 },
  A6: { width: 105, height: 148 },
  Crown: { width: 189, height: 246 },
};

export type ChapterMode = 'newPage' | 'inline';
export type FolioPosition = 'bottom' | 'top';
export type FootnoteNumbering = 'page' | 'global';
export type ImageAlign = 'start' | 'center' | 'end';
/** How chapter (letter) headings are decorated. */
export type ChapterStyle = 'rule' | 'plain' | 'boxed' | 'inverse' | 'ornament' | 'double';
export const CHAPTER_STYLES: ChapterStyle[] = ['rule', 'plain', 'boxed', 'inverse', 'ornament', 'double'];

/** Elements of the printed page whose typography can be overridden. */
export type TextStyleKey =
  | 'headword' | 'grammar' | 'root' | 'senseNo' | 'definition' | 'translation' | 'example'
  | 'exampleTranslation' | 'relation' | 'footnote' | 'chapter' | 'runningHead' | 'folio' | 'indexWord';
export const TEXT_STYLE_KEYS: TextStyleKey[] = [
  'headword', 'grammar', 'root', 'senseNo', 'definition', 'translation', 'example',
  'exampleTranslation', 'relation', 'footnote', 'chapter', 'runningHead', 'folio', 'indexWord',
];

/** Overrides of one element; unset properties keep the default look. */
export interface TextStyle {
  font?: string;
  /** Size relative to the surrounding text (1 = same). */
  scale?: number;
  bold?: boolean;
  italic?: boolean;
  /** #rrggbb */
  color?: string;
}

export interface LayoutSettings {
  page: { preset: PagePreset; width: number; height: number };
  /** Inner = binding side. Mirrored on facing pages. */
  margins: { top: number; bottom: number; inner: number; outer: number };
  columns: 1 | 2 | 3;
  columnGap: number;
  columnRule: boolean;
  fonts: { arabic: string; latin: string };
  /** Base size of entry text (pt). */
  fontSize: number;
  lineHeight: number;
  headwordScale: number;
  /** Space between entries (pt). */
  entrySpacing: number;
  hangingIndent: number;
  justify: boolean;
  runningHead: boolean;
  chapterMode: ChapterMode;
  thumbIndex: boolean;
  folio: FolioPosition;
  numbering: { body: NumeralStyle; front: NumeralStyle; startAt: number };
  footnotes: FootnoteNumbering;
  /** Start the dictionary body on a right-hand (recto) page. */
  bodyOnRecto: boolean;
  pdf: { bleed: number; cropMarks: boolean };
  /** Accent colour: thumb tabs, decorated chapter headings, rules. */
  accent: string;
  chapterStyle: ChapterStyle;
  /** Rule under the running head. */
  headRule: boolean;
  styles: Partial<Record<TextStyleKey, TextStyle>>;
}

export interface FrontMatter {
  titlePage: boolean;
  copyrightPage: boolean;
  introduction: boolean;
  guide: boolean;
  symbols: boolean;
  toc: boolean;
  /** Target languages for which a reverse index is appended. */
  reverseIndexes: string[];
  reverseIndexColumns: 1 | 2 | 3;
  title: string;
  subtitle: string;
  authors: string;
  publisher: string;
  place: string;
  year: string;
  edition: string;
  isbn: string;
  copyright: string;
  introductionText: string;
  guideText: string;
}

export function defaultLayout(sourceLang = 'ar'): LayoutSettings {
  const ar = sourceLang === 'ar';
  return {
    page: { preset: 'B5', ...PAGE_PRESETS.B5 },
    margins: { top: 16, bottom: 16, inner: 18, outer: 14 },
    columns: 2,
    columnGap: 6,
    columnRule: true,
    fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
    fontSize: 10,
    lineHeight: 1.45,
    headwordScale: 1.15,
    entrySpacing: 2.5,
    hangingIndent: 3,
    justify: true,
    runningHead: true,
    chapterMode: 'newPage',
    thumbIndex: true,
    folio: 'bottom',
    numbering: { body: ar ? 'arabic-indic' : scriptOf(sourceLang) === 'Adlm' ? 'adlam' : 'western', front: ar ? 'abjad' : 'roman', startAt: 1 },
    footnotes: 'page',
    bodyOnRecto: true,
    pdf: { bleed: 3, cropMarks: false },
    accent: '#222222',
    chapterStyle: 'rule',
    headRule: true,
    styles: {},
  };
}

export function defaultFrontMatter(title = '', authors = ''): FrontMatter {
  return {
    titlePage: true,
    copyrightPage: true,
    introduction: false,
    guide: false,
    symbols: true,
    toc: true,
    reverseIndexes: [],
    reverseIndexColumns: 3,
    title,
    subtitle: '',
    authors,
    publisher: '',
    place: '',
    year: String(new Date().getFullYear()),
    edition: '',
    isbn: '',
    copyright: '',
    introductionText: '',
    guideText: '',
  };
}

/** Merge stored (possibly older) settings over the defaults so new keys always exist. */
export function mergeLayout(stored: Partial<LayoutSettings> | null | undefined, sourceLang?: string): LayoutSettings {
  const d = defaultLayout(sourceLang);
  if (!stored) return d;
  return {
    ...d, ...stored,
    page: { ...d.page, ...stored.page },
    margins: { ...d.margins, ...stored.margins },
    fonts: { ...d.fonts, ...stored.fonts },
    numbering: { ...d.numbering, ...stored.numbering },
    pdf: { ...d.pdf, ...stored.pdf },
    styles: { ...(stored.styles ?? {}) },
  };
}

export function mergeFrontMatter(stored: Partial<FrontMatter> | null | undefined, title = '', authors = ''): FrontMatter {
  return { ...defaultFrontMatter(title, authors), ...(stored ?? {}) };
}

/** Basic ISBN-10/13 checksum validation (hyphens and spaces ignored). */
export function isValidIsbn(isbn: string): boolean {
  const s = isbn.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{13}$/.test(s)) {
    const sum = [...s].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0;
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((acc, c, i) => acc + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
    return sum % 11 === 0;
  }
  return false;
}
