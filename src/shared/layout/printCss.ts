/**
 * CSS of the printed page, generated from the layout settings.
 * Used identically by the in-app page preview and by the PDF print window.
 * Lengths are in mm and sizes in pt, so the result is resolution-independent.
 */
import { ajamiFamily } from '../fonts/registry';
import type { ChapterStyle, LayoutSettings, TextStyle, TextStyleKey } from './settings';

/** CSS selectors of each styleable element (inside .lx-book). */
export const STYLE_SELECTORS: Record<TextStyleKey, string[]> = {
  headword: ['.lx-hw'], grammar: ['.lx-gram', '.lx-label'], root: ['.lx-root'], senseNo: ['.lx-sn'],
  definition: ['.lx-def'], translation: ['.lx-tr'], example: ['.lx-exs'], exampleTranslation: ['.lx-ext'],
  relation: ['.lx-relw'], footnote: ['.lx-fn'], chapter: ['.lx-chapter', '.lx-ixchapter'], runningHead: ['.lx-rh'],
  folio: ['.lx-folio'], indexWord: ['.lx-ixw'],
};

/** CSS declarations of a text style override. */
export function styleDecls(s: TextStyle): string {
  const d: string[] = [];
  if (s.font) d.push(`font-family: '${s.font.replace(/'/g, "\\'")}', 'Amiri', 'Noto Serif', serif`);
  if (s.scale && s.scale !== 1) d.push(`font-size: ${s.scale}em`);
  if (s.bold !== undefined) d.push(`font-weight: ${s.bold ? 700 : 400}`);
  if (s.italic !== undefined) d.push(`font-style: ${s.italic ? 'italic' : 'normal'}`);
  if (s.color) d.push(`color: ${s.color}`);
  return d.join('; ');
}

function chapterCss(style: ChapterStyle, accent: string): string {
  switch (style) {
    case 'plain': return '.lx-chapter { border-bottom: 0; }';
    case 'boxed': return `.lx-chapter { border: 0.8pt solid ${accent}; padding: 1.5mm 0; margin-inline: 20%; }`;
    case 'inverse': return `.lx-chapter { border: 0; background: ${accent}; color: #fff; padding: 1.5mm 0; }`;
    case 'ornament': return `.lx-chapter { border-bottom: 0; } .lx-chapter::before, .lx-chapter::after { content: '۞'; color: ${accent}; font-size: .55em; vertical-align: middle; margin: 0 4mm; }`;
    case 'double': return `.lx-chapter { border-top: 2.2pt double ${accent}; border-bottom: 2.2pt double ${accent}; padding: 1.5mm 0; }`;
    default: return `.lx-chapter { border-bottom-color: ${accent}; }`;
  }
}

/** Font families bundled with the app (more come with font import in phase 3). */
export const PRINT_FONTS = {
  arabic: ['Amiri', 'Scheherazade New', 'Noto Naskh Arabic', 'Noto Sans Arabic'],
  latin: ['Noto Serif', 'Amiri', 'Scheherazade New'],
};

export function printCss(l: LayoutSettings): string {
  // Adlam has no font setting of its own: Noto Sans Adlam (bundled) is used, and is also the last fallback.
  const la = `'${l.fonts.latin}', 'Noto Serif', 'Noto Sans Adlam', serif`;
  const ad = `'Noto Sans Adlam', ${la}`;
  // Characters the Arabic font lacks (ɓ ɗ ŋ ɲ ƴ in an untagged running head or thumb tab…)
  // fall back to the book's Latin font rather than to whatever the system has.
  const ar = `'${l.fonts.arabic}', 'Amiri', 'Noto Naskh Arabic', ${la}`;
  const aj = `'${ajamiFamily(l.fonts.arabic)}', 'Scheherazade New', 'Noto Naskh Arabic', ${la}`;
  const fs = l.fontSize;
  return `
.lx-book { --fs: ${fs}pt; --lh: ${l.lineHeight}; font-family: ${ar}; font-size: var(--fs); line-height: var(--lh); color: #111; }
.lx-book [lang=fr], .lx-book [lang=en], .lx-book [lang=ff], .lx-book [lang=es], .lx-book [lang=de], .lx-book [lang=it],
.lx-book [lang=tr], .lx-book [lang=ru], .lx-book [dir=ltr] { font-family: ${la}; unicode-bidi: isolate; }
.lx-book [lang=ar], .lx-book [lang=fa], .lx-book [lang=ur] { font-family: ${ar}; unicode-bidi: isolate; }
.lx-book [lang="ff-Arab"] { font-family: ${aj}; unicode-bidi: isolate; }
.lx-book [lang="ff-Adlm"] { font-family: ${ad}; unicode-bidi: isolate; }

.lx-sheet { position: relative; background: #fff; overflow: hidden; contain: size layout paint; break-after: page; }
.lx-trim { position: absolute; overflow: hidden; background: #fff; }
.lx-area { position: absolute; display: flex; flex-direction: column; }
.lx-rh { flex: none; height: ${(fs * 1.6).toFixed(1)}pt; display: flex; justify-content: space-between; align-items: flex-end;
  border-bottom: 0.6pt solid #222; margin-bottom: 2.5mm; padding-bottom: 0.8mm; font-weight: 700; font-size: ${(fs * 0.95).toFixed(1)}pt; }
.lx-rh .lx-rh-mid { font-size: ${(fs * 1.15).toFixed(1)}pt; }
.lx-rh.lx-rh-title { justify-content: center; font-weight: 400; font-style: italic; }
.lx-band:empty { display: none; }
.lx-band { flex: none; }
.lx-cols { flex: 1; min-height: 0; display: flex; gap: ${l.columnGap}mm; }
.lx-col { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }
.lx-cols.ruled .lx-col + .lx-col::before { content: ''; position: absolute; top: 0; bottom: 0; inset-inline-start: -${(l.columnGap / 2).toFixed(2)}mm; border-inline-start: 0.4pt solid #888; }
.lx-colbody { flex: 1; min-height: 0; overflow: hidden; position: relative; }
.lx-colnotes:empty { display: none; }
.lx-colnotes { flex: none; border-top: 0.4pt solid #777; padding-top: 0.8mm; margin-top: 1mm; font-size: ${(fs * 0.8).toFixed(1)}pt; line-height: 1.3; }
.lx-folio { flex: none; height: ${(fs * 1.6).toFixed(1)}pt; display: flex; align-items: flex-end; justify-content: center; font-size: ${(fs * 0.95).toFixed(1)}pt; }
.lx-thumb { position: absolute; display: flex; align-items: center; justify-content: center; background: #222; color: #fff;
  font-weight: 700; font-size: ${(fs * 1.2).toFixed(1)}pt; }
.lx-crop { position: absolute; background: #000; }

.lx-entry { padding-bottom: ${l.entrySpacing}pt; text-align: ${l.justify ? 'justify' : 'start'};
  padding-inline-start: ${l.hangingIndent}mm; text-indent: -${l.hangingIndent}mm; hyphens: auto; }
.lx-entry.lx-cont { text-indent: 0; }
.lx-hw { font-weight: 700; font-size: ${l.headwordScale}em; }
.lx-hom { font-size: .6em; vertical-align: super; line-height: 0; }
.lx-ipa { font-family: ${la}; }
.lx-gram, .lx-label, .lx-reltype { font-style: italic; }
.lx-gram[dir=rtl], .lx-label[dir=rtl], .lx-reltype[dir=rtl] { font-style: normal; color: #444; }
.lx-root { color: #444; }
.lx-sn { font-weight: 700; }
.lx-exmark { font-size: .75em; }
.lx-ext { font-style: italic; }
.lx-relw { font-weight: 700; }
.lx-langsep { color: #777; }
.lx-fnref, .lx-fnno { font-size: .65em; vertical-align: super; line-height: 0; }
.lx-fn { margin: 0 0 0.6mm; }
.lx-fig { margin-block: 1mm ${l.entrySpacing}pt; break-inside: avoid; }
.lx-fig img { display: block; width: 100%; height: auto; }
.lx-fig figcaption { font-size: .82em; text-align: center; font-style: italic; }
.lx-chapter { margin: 0 0 2mm; padding: 1mm 0; font-size: ${(fs * 2.6).toFixed(1)}pt; line-height: 1.1; text-align: center; font-weight: 700;
  border-bottom: 0.8pt solid #222; }
.lx-band .lx-chapter { margin-bottom: 3mm; }
.lx-heading { margin: 0 0 4mm; font-size: ${(fs * 1.8).toFixed(1)}pt; text-align: center; font-weight: 700; }
.lx-subheading { margin: 3mm 0 1.5mm; font-size: ${(fs * 1.15).toFixed(1)}pt; }
.lx-para { margin: 0 0 2mm; text-align: justify; }
.lx-symbols { border-collapse: collapse; margin: 0 auto 3mm; }
.lx-symbols th { padding: 0.8mm 3mm; font-weight: 700; text-align: center; }
.lx-symbols td { padding: 0.8mm 2mm; }
.lx-toc { display: flex; align-items: baseline; gap: 1.5mm; margin-bottom: 1mm; }
.lx-toc-main { font-weight: 700; margin-top: 2mm; }
.lx-toc-sub { padding-inline-start: 6mm; }
.lx-tocdots { flex: 1; border-bottom: 0.6pt dotted #666; transform: translateY(-0.8mm); }
.lx-ix { margin: 0 0 0.6mm; padding-inline-start: 3mm; text-indent: -3mm; font-size: .92em; }
.lx-ixw { font-weight: 700; }
.lx-pg { font-size: .9em; color: #333; }
.lx-ixchapter { margin: 1.5mm 0 1mm; text-align: center; font-size: 1.4em; border-bottom: 0.5pt solid #444; }
.lx-titlepage { height: 100%; display: flex; flex-direction: column; justify-content: space-between; text-align: center; padding: 30% 0 0; }
.lx-titlepage h1 { font-size: ${(fs * 3.2).toFixed(1)}pt; margin: 0 0 6mm; line-height: 1.2; }
.lx-tp-sub { font-size: ${(fs * 1.5).toFixed(1)}pt; margin: 0 0 14mm; }
.lx-tp-auth { font-size: ${(fs * 1.4).toFixed(1)}pt; }
.lx-tp-pub { font-size: ${(fs * 1.1).toFixed(1)}pt; }
.lx-copyright { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; font-size: ${(fs * 0.9).toFixed(1)}pt; }
.lx-copyright table { border-collapse: collapse; margin: 2mm 0; }
.lx-copyright th { text-align: start; padding-inline-end: 4mm; font-weight: 700; }
.lx-cr-title { font-weight: 700; }

/* template: accent, chapter style, running-head rule */
.lx-thumb { background: ${l.accent}; }
.lx-rh { border-bottom-color: ${l.headRule ? l.accent : 'transparent'}; }
${chapterCss(l.chapterStyle, l.accent)}
/* text style overrides (after the defaults, with higher specificity than the per-language font rules) */
${(Object.keys(l.styles) as TextStyleKey[]).map((k) => {
    const decls = styleDecls(l.styles[k] ?? {});
    return decls ? `${STYLE_SELECTORS[k].map((sel) => `.lx-book ${sel}`).join(', ')} { ${decls} }` : '';
  }).join('\n')}
`;
}
