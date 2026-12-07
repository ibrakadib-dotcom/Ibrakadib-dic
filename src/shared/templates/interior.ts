/**
 * Built-in interior (page layout) templates. A template is a partial layout:
 * applying it keeps everything it does not mention (numbering, PDF options)
 * and, optionally, the current paper size and margins.
 */
import { PAGE_PRESETS, type LayoutSettings, type PagePreset } from '../layout/settings';

type L3 = { ar: string; fr: string; en: string };

export interface LayoutPatch {
  page?: PagePreset;
  margins?: LayoutSettings['margins'];
  columns?: LayoutSettings['columns'];
  columnGap?: number;
  columnRule?: boolean;
  fonts?: Partial<LayoutSettings['fonts']>;
  fontSize?: number;
  lineHeight?: number;
  headwordScale?: number;
  entrySpacing?: number;
  hangingIndent?: number;
  justify?: boolean;
  runningHead?: boolean;
  chapterMode?: LayoutSettings['chapterMode'];
  thumbIndex?: boolean;
  folio?: LayoutSettings['folio'];
  footnotes?: LayoutSettings['footnotes'];
  accent?: string;
  chapterStyle?: LayoutSettings['chapterStyle'];
  headRule?: boolean;
  /** Replaces the text styles entirely. */
  styles?: LayoutSettings['styles'];
}

export interface InteriorTemplate { id: string; name: L3; desc: L3; patch: LayoutPatch }

const M = (top: number, bottom: number, inner: number, outer: number) => ({ top, bottom, inner, outer });

export const INTERIOR_TEMPLATES: InteriorTemplate[] = [
  {
    id: 'classic', name: { ar: 'كلاسيكي', fr: 'Classique', en: 'Classic' },
    desc: { ar: 'عمودان بخط فاصل، Amiri، رأس صفحة بكلمات الدليل', fr: 'Deux colonnes avec filet, Amiri, mots-repères', en: 'Two ruled columns, Amiri, guide words' },
    patch: { page: 'B5', margins: M(16, 16, 18, 14), columns: 2, columnGap: 6, columnRule: true, fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
      fontSize: 10, lineHeight: 1.45, headwordScale: 1.15, entrySpacing: 2.5, hangingIndent: 3, justify: true, chapterMode: 'newPage',
      thumbIndex: true, accent: '#222222', chapterStyle: 'rule', headRule: true, styles: {} },
  },
  {
    id: 'heritage', name: { ar: 'تراثي', fr: 'Patrimoine', en: 'Heritage' },
    desc: { ar: 'زخرفة ۞ للأبواب ولون بني للمداخل وأرقام المعاني', fr: 'Ornements ۞, entrées et numéros de sens en brun', en: '۞ ornaments, brown headwords and sense numbers' },
    patch: { page: 'Royal', margins: M(17, 18, 19, 14), columns: 2, columnGap: 7, columnRule: true, fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
      fontSize: 10.5, lineHeight: 1.5, headwordScale: 1.2, entrySpacing: 3, hangingIndent: 3, justify: true, chapterMode: 'newPage',
      thumbIndex: true, accent: '#7a4a1e', chapterStyle: 'ornament', headRule: true,
      styles: { headword: { color: '#7a4a1e' }, senseNo: { color: '#7a4a1e' }, chapter: { color: '#7a4a1e' } } },
  },
  {
    id: 'modern', name: { ar: 'حديث', fr: 'Moderne', en: 'Modern' },
    desc: { ar: 'خط بلا زوائد، عناوين معكوسة اللون، دون خطوط فاصلة', fr: 'Sans empattement, titres en réserve, sans filets', en: 'Sans-serif, inverse headings, no rules' },
    patch: { page: 'B5', margins: M(15, 16, 17, 13), columns: 2, columnGap: 7, columnRule: false, fonts: { arabic: 'Noto Sans Arabic', latin: 'Noto Serif' },
      fontSize: 9.5, lineHeight: 1.5, headwordScale: 1.1, entrySpacing: 3, hangingIndent: 0, justify: false, chapterMode: 'newPage',
      thumbIndex: true, accent: '#1f5f8b', chapterStyle: 'inverse', headRule: false,
      styles: { headword: { color: '#1f5f8b' }, senseNo: { color: '#1f5f8b' } } },
  },
  {
    id: 'pocket', name: { ar: 'جيب', fr: 'Poche', en: 'Pocket' },
    desc: { ar: 'مقاس A6 ونص صغير وأبواب متصلة لتوفير الصفحات', fr: 'Format A6, petit corps, lettres à la suite', en: 'A6, small type, letters run on' },
    patch: { page: 'A6', margins: M(9, 10, 11, 8), columns: 2, columnGap: 4, columnRule: true, fonts: { arabic: 'Noto Naskh Arabic', latin: 'Noto Serif' },
      fontSize: 7.5, lineHeight: 1.3, headwordScale: 1.1, entrySpacing: 1.5, hangingIndent: 2, justify: true, chapterMode: 'inline',
      thumbIndex: true, accent: '#333333', chapterStyle: 'plain', headRule: true, styles: {} },
  },
  {
    id: 'school', name: { ar: 'مدرسي', fr: 'Scolaire', en: 'School' },
    desc: { ar: 'نص كبير ومسافات واسعة وألوان تساعد التلاميذ', fr: 'Grand corps, aéré, couleurs pour les élèves', en: 'Large type, airy, colours for pupils' },
    patch: { page: 'A4', margins: M(18, 18, 20, 15), columns: 2, columnGap: 9, columnRule: false, fonts: { arabic: 'Noto Naskh Arabic', latin: 'Noto Serif' },
      fontSize: 12, lineHeight: 1.6, headwordScale: 1.25, entrySpacing: 6, hangingIndent: 0, justify: false, chapterMode: 'newPage',
      thumbIndex: true, accent: '#c0392b', chapterStyle: 'boxed', headRule: true,
      styles: { headword: { color: '#c0392b' }, example: { color: '#2c3e50' }, translation: { color: '#1a5276' } } },
  },
  {
    id: 'academic', name: { ar: 'أكاديمي', fr: 'Académique', en: 'Academic' },
    desc: { ar: 'خط Scheherazade، حواشٍ متسلسلة، عناوين بخطين مزدوجين', fr: 'Scheherazade, notes continues, doubles filets', en: 'Scheherazade, continuous notes, double rules' },
    patch: { page: 'Royal', margins: M(18, 20, 20, 15), columns: 2, columnGap: 6, columnRule: true, fonts: { arabic: 'Scheherazade New', latin: 'Noto Serif' },
      fontSize: 10.5, lineHeight: 1.4, headwordScale: 1.1, entrySpacing: 2.5, hangingIndent: 4, justify: true, chapterMode: 'newPage',
      thumbIndex: false, footnotes: 'global', accent: '#333333', chapterStyle: 'double', headRule: true,
      styles: { grammar: { color: '#555555' } } },
  },
  {
    id: 'encyclopedic', name: { ar: 'موسوعي', fr: 'Encyclopédique', en: 'Encyclopedic' },
    desc: { ar: 'ثلاثة أعمدة على A4 لمعاجم كبيرة', fr: 'Trois colonnes en A4 pour les grands dictionnaires', en: 'Three columns on A4 for large dictionaries' },
    patch: { page: 'A4', margins: M(15, 16, 17, 12), columns: 3, columnGap: 5, columnRule: true, fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
      fontSize: 9, lineHeight: 1.4, headwordScale: 1.15, entrySpacing: 2, hangingIndent: 2.5, justify: true, chapterMode: 'newPage',
      thumbIndex: true, accent: '#2d3e50', chapterStyle: 'inverse', headRule: true, styles: { headword: { color: '#2d3e50' } } },
  },
  {
    id: 'glossary', name: { ar: 'مسرد مصطلحات', fr: 'Glossaire', en: 'Glossary' },
    desc: { ar: 'عمود واحد بإزاحة معلقة واسعة، مناسب للمسارد القصيرة', fr: 'Une colonne, large retrait suspendu', en: 'One column, wide hanging indent' },
    patch: { page: 'A5', margins: M(18, 18, 20, 16), columns: 1, columnGap: 6, columnRule: false, fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
      fontSize: 10.5, lineHeight: 1.5, headwordScale: 1.1, entrySpacing: 4, hangingIndent: 7, justify: false, chapterMode: 'inline',
      thumbIndex: false, accent: '#444444', chapterStyle: 'plain', headRule: true, styles: {} },
  },
  {
    id: 'trilingual', name: { ar: 'ثلاثي اللغات', fr: 'Trilingue', en: 'Trilingual' },
    desc: { ar: 'تمييز لغات الترجمة بالألوان', fr: 'Langues cibles distinguées par la couleur', en: 'Target languages set off by colour' },
    patch: { page: 'B5', margins: M(16, 16, 18, 14), columns: 2, columnGap: 6, columnRule: true, fonts: { arabic: 'Amiri', latin: 'Noto Serif' },
      fontSize: 9.5, lineHeight: 1.45, headwordScale: 1.15, entrySpacing: 3, hangingIndent: 3, justify: true, chapterMode: 'newPage',
      thumbIndex: true, accent: '#1a5276', chapterStyle: 'rule', headRule: true,
      styles: { translation: { color: '#1a5276' }, exampleTranslation: { color: '#555555' } } },
  },
  {
    id: 'illustrated', name: { ar: 'مصوّر', fr: 'Illustré', en: 'Illustrated' },
    desc: { ar: 'للمعاجم المصورة: نص كبير ومداخل ملونة ومسافات للصور', fr: 'Pour dictionnaires illustrés : grand corps, couleurs', en: 'For picture dictionaries: large, colourful' },
    patch: { page: 'A4', margins: M(18, 18, 20, 16), columns: 2, columnGap: 10, columnRule: false, fonts: { arabic: 'Noto Naskh Arabic', latin: 'Noto Serif' },
      fontSize: 12, lineHeight: 1.55, headwordScale: 1.35, entrySpacing: 7, hangingIndent: 0, justify: false, chapterMode: 'newPage',
      thumbIndex: true, accent: '#16a085', chapterStyle: 'inverse', headRule: false, styles: { headword: { color: '#16a085' } } },
  },
  {
    id: 'economy', name: { ar: 'اقتصادي', fr: 'Économique', en: 'Economy' },
    desc: { ar: 'أقل عدد من الصفحات: هوامش ضيقة ونص مكثف', fr: 'Le moins de pages : marges étroites, texte dense', en: 'Fewest pages: tight margins, dense text' },
    patch: { page: 'A5', margins: M(10, 12, 13, 9), columns: 2, columnGap: 4, columnRule: true, fonts: { arabic: 'Noto Naskh Arabic', latin: 'Noto Serif' },
      fontSize: 8.5, lineHeight: 1.3, headwordScale: 1.1, entrySpacing: 1, hangingIndent: 2, justify: true, chapterMode: 'inline',
      thumbIndex: false, accent: '#222222', chapterStyle: 'plain', headRule: true, styles: {} },
  },
  {
    id: 'elegant', name: { ar: 'أنيق', fr: 'Élégant', en: 'Elegant' },
    desc: { ar: 'مقاس كبير وخط Scheherazade ولمسات ذهبية', fr: 'Grand format, Scheherazade, touches dorées', en: 'Large format, Scheherazade, gold accents' },
    patch: { page: 'Crown', margins: M(20, 22, 22, 17), columns: 2, columnGap: 8, columnRule: false, fonts: { arabic: 'Scheherazade New', latin: 'Noto Serif' },
      fontSize: 11, lineHeight: 1.45, headwordScale: 1.2, entrySpacing: 3.5, hangingIndent: 3, justify: true, chapterMode: 'newPage',
      thumbIndex: true, accent: '#8e6c3a', chapterStyle: 'ornament', headRule: false,
      styles: { senseNo: { color: '#8e6c3a' }, chapter: { color: '#8e6c3a' }, runningHead: { color: '#8e6c3a' } } },
  },
];

/** Apply a template; `keepPage` preserves the current paper size and margins. */
export function applyLayoutPatch(base: LayoutSettings, p: LayoutPatch, keepPage = false): LayoutSettings {
  const { page, margins, fonts, styles, ...rest } = p;
  const out: LayoutSettings = { ...base, ...rest, fonts: { ...base.fonts, ...fonts }, styles: styles ? { ...styles } : base.styles };
  if (!keepPage) {
    if (page && page !== 'custom') out.page = { preset: page, ...PAGE_PRESETS[page] };
    if (margins) out.margins = { ...margins };
  }
  return out;
}

/** The parts of a layout a user template stores (everything but numbering/PDF settings). */
export function layoutToPatch(l: LayoutSettings): LayoutPatch & { pageSize?: { width: number; height: number } } {
  return {
    page: l.page.preset, pageSize: { width: l.page.width, height: l.page.height }, margins: { ...l.margins }, columns: l.columns,
    columnGap: l.columnGap, columnRule: l.columnRule, fonts: { ...l.fonts }, fontSize: l.fontSize, lineHeight: l.lineHeight,
    headwordScale: l.headwordScale, entrySpacing: l.entrySpacing, hangingIndent: l.hangingIndent, justify: l.justify,
    runningHead: l.runningHead, chapterMode: l.chapterMode, thumbIndex: l.thumbIndex, folio: l.folio, footnotes: l.footnotes,
    accent: l.accent, chapterStyle: l.chapterStyle, headRule: l.headRule, styles: JSON.parse(JSON.stringify(l.styles)) as LayoutSettings['styles'],
  };
}

/** Apply a user template (which may carry a custom page size). */
export function applyUserLayout(base: LayoutSettings, data: unknown, keepPage = false): LayoutSettings {
  const p = data as LayoutPatch & { pageSize?: { width: number; height: number } };
  const out = applyLayoutPatch(base, { ...p, page: p.page === 'custom' ? undefined : p.page }, keepPage);
  if (!keepPage && p.page === 'custom' && p.pageSize) out.page = { preset: 'custom', ...p.pageSize };
  return out;
}
