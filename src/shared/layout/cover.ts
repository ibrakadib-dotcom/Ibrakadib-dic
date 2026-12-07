/**
 * Book cover: settings, geometry of the full wrap (back, spine, front with
 * bleed) and the HTML/CSS that draws it. The same HTML is shown in the cover
 * dialog and printed to PDF.
 *
 * Flat wrap, seen from outside:
 *   left-to-right book:  [ back | spine | front ]
 *   right-to-left book:  [ front | spine | back ]   (spine on the right of the front)
 */
import { escapeHtml } from './entryHtml';
import { ean13Svg, isbnToEan13 } from './barcode';

export type CoverDesign =
  | 'frame' | 'band' | 'split' | 'geometric' | 'letter' | 'photo'
  | 'minimal' | 'stripes' | 'arch' | 'gradient' | 'academic' | 'corner';

export const COVER_DESIGNS: CoverDesign[] = ['frame', 'band', 'split', 'geometric', 'letter', 'photo', 'minimal', 'stripes', 'arch', 'gradient', 'academic', 'corner'];

export interface CoverSettings {
  /** Id of the template it was made from (built-in or user). */
  template: string;
  design: CoverDesign;
  /** Empty strings fall back to the front-matter values. */
  title: string;
  subtitle: string;
  authors: string;
  publisher: string;
  /** Text of the back cover. */
  backText: string;
  colors: { bg: string; fg: string; accent: string };
  fonts: { title: string; text: string };
  /** Optional picture (stored in the project's media). */
  imageId: string | null;
  imageOpacity: number;
  /** Interior page count for the spine; null = computed by paginating the book. */
  pageCount: number | null;
  /** Paper thickness per leaf (two pages), mm. 80 g/m² offset ≈ 0.1 mm. */
  paperThickness: number;
  spineText: boolean;
  barcode: boolean;
  bleed: number;
  cropMarks: boolean;
}

export function defaultCover(): CoverSettings {
  return {
    template: 'heritage-frame', design: 'frame',
    title: '', subtitle: '', authors: '', publisher: '', backText: '',
    colors: { bg: '#5b2c16', fg: '#f6ead2', accent: '#d4a857' },
    fonts: { title: 'Amiri', text: 'Amiri' },
    imageId: null, imageOpacity: 1,
    pageCount: null, paperThickness: 0.1, spineText: true, barcode: true, bleed: 3, cropMarks: true,
  };
}

export function mergeCover(stored: Partial<CoverSettings> | null | undefined): CoverSettings {
  const d = defaultCover();
  if (!stored) return d;
  return { ...d, ...stored, colors: { ...d.colors, ...stored.colors }, fonts: { ...d.fonts, ...stored.fonts } };
}

export interface CoverGeometry {
  trimW: number; trimH: number; spine: number; bleed: number;
  /** Slug for crop marks around the bleed (0 without marks). */
  slug: number;
  /** Whole printed sheet. */
  sheetW: number; sheetH: number;
  pages: number;
}

const SLUG = 10;

/** Spine width = leaves × paper thickness (+0.5 mm for the cover board/glue), min 1 mm. */
export function spineWidth(pages: number, paperThickness: number): number {
  const leaves = Math.ceil(Math.max(0, pages) / 2);
  return Math.max(1, Math.round((leaves * paperThickness + 0.5) * 10) / 10);
}

export function coverGeometry(page: { width: number; height: number }, cover: CoverSettings, pages: number): CoverGeometry {
  const spine = spineWidth(pages, cover.paperThickness);
  const slug = cover.cropMarks ? SLUG : 0;
  const bleed = cover.bleed;
  return {
    trimW: page.width, trimH: page.height, spine, bleed, slug, pages,
    sheetW: 2 * page.width + spine + 2 * (bleed + slug),
    sheetH: page.height + 2 * (bleed + slug),
  };
}

export interface CoverText {
  title: string; subtitle: string; authors: string; publisher: string; backText: string; isbn: string;
  lang: string; dir: 'rtl' | 'ltr';
}

/** Escaped text with line breaks kept. */
const t = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');

/** Decorative layers of each design, drawn inside the front panel. */
function frontDecor(d: CoverDesign, text: CoverText, hasImage: boolean): string {
  const initial = escapeHtml([...text.title.trim()][0] ?? '');
  switch (d) {
    case 'frame': return '<div class="cv-frame"></div><div class="cv-frame cv-frame2"></div>';
    case 'band': return '<div class="cv-band"></div>';
    case 'split': return '<div class="cv-split"></div>';
    case 'geometric': return '<div class="cv-geo"></div>';
    case 'letter': return `<div class="cv-letter" aria-hidden="true">${initial}</div>`;
    case 'photo': return hasImage ? '<div class="cv-shade"></div>' : '';
    case 'stripes': return '<div class="cv-stripes"></div>';
    case 'arch': return '<div class="cv-arch"></div>';
    case 'gradient': return '<div class="cv-grad"></div>';
    case 'academic': return '<div class="cv-acad-top"></div><div class="cv-acad-rule"></div>';
    case 'corner': return '<div class="cv-corner cv-c1"></div><div class="cv-corner cv-c2"></div><div class="cv-corner cv-c3"></div><div class="cv-corner cv-c4"></div>';
    default: return '';
  }
}

/** CSS of the cover (scoped under .lx-cover). */
export function coverCss(c: CoverSettings, g: CoverGeometry): string {
  const { bg, fg, accent } = c.colors;
  const ft = `'${c.fonts.title}', 'Amiri', 'Noto Serif', serif`;
  const fx = `'${c.fonts.text}', 'Amiri', 'Noto Serif', serif`;
  const h = g.trimH;
  return `
.lx-cover { position: relative; width: ${g.sheetW}mm; height: ${g.sheetH}mm; background: #fff; overflow: hidden; color: ${fg}; font-family: ${fx}; }
.lx-cover .cv-art { position: absolute; left: ${g.slug}mm; top: ${g.slug}mm; width: ${g.sheetW - 2 * g.slug}mm; height: ${g.sheetH - 2 * g.slug}mm; background: ${bg}; overflow: hidden; }
.lx-cover .cv-panel { position: absolute; top: ${g.bleed}mm; height: ${h}mm; overflow: visible; }
.lx-cover .cv-front, .lx-cover .cv-back { width: ${g.trimW}mm; }
.lx-cover .cv-spine { width: ${g.spine}mm; display: flex; align-items: center; justify-content: center; }
.lx-cover .cv-img { position: absolute; inset: -${g.bleed}mm; background-size: cover; background-position: center; opacity: ${c.imageOpacity}; }
.lx-cover .cv-content { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; text-align: center; padding: ${h * 0.12}mm ${g.trimW * 0.1}mm ${h * 0.07}mm; }
.lx-cover .cv-title { font-family: ${ft}; font-weight: 700; font-size: ${Math.min(h * 0.11, g.trimW * 0.16).toFixed(1)}mm; line-height: 1.25; margin: 0; }
.lx-cover .cv-sub { font-size: ${(h * 0.035).toFixed(1)}mm; margin-top: ${h * 0.03}mm; color: ${accent}; line-height: 1.4; }
.lx-cover .cv-auth { margin-top: auto; font-size: ${(h * 0.033).toFixed(1)}mm; font-weight: 700; }
.lx-cover .cv-pub { margin-top: ${h * 0.02}mm; font-size: ${(h * 0.024).toFixed(1)}mm; opacity: .85; }
.lx-cover .cv-back .cv-content { justify-content: flex-start; text-align: justify; font-size: ${(h * 0.021).toFixed(1)}mm; line-height: 1.7; padding-top: ${h * 0.14}mm; }
.lx-cover .cv-backtitle { font-family: ${ft}; font-size: ${(h * 0.04).toFixed(1)}mm; font-weight: 700; color: ${accent}; margin-bottom: ${h * 0.025}mm; text-align: center; width: 100%; }
.lx-cover .cv-barcode { position: absolute; bottom: ${h * 0.06}mm; inset-inline-end: ${g.trimW * 0.1}mm; background: #fff; padding: 2mm 3mm 1mm; }
.lx-cover .cv-barcode svg { display: block; width: 37.3mm; height: auto; }
.lx-cover .cv-spinetext { white-space: nowrap; font-family: ${ft}; font-weight: 700; font-size: ${Math.min(g.spine * 0.55, 6).toFixed(2)}mm;
  writing-mode: vertical-rl; display: flex; gap: 4mm; align-items: center; max-height: ${h * 0.9}mm; overflow: hidden; }
.lx-cover .cv-spinetext .cv-sp-auth { font-weight: 400; opacity: .85; }
.lx-cover .cv-crop { position: absolute; background: #000; }
/* designs */
.lx-cover .cv-frame { position: absolute; inset: ${h * 0.035}mm; border: 0.8mm solid ${accent}; }
.lx-cover .cv-frame2 { inset: ${h * 0.035 + 2}mm; border-width: 0.3mm; }
/* The band is the title's own background, so it grows with a long or two-line title. */
.lx-cover .cv-band { display: none; }
.lx-cover.d-band .cv-front .cv-content { justify-content: flex-start; padding-top: ${h * 0.34}mm; }
.lx-cover.d-band .cv-title { align-self: stretch; margin-inline: -${g.trimW * 0.1}mm; padding: ${h * 0.04}mm ${g.trimW * 0.1}mm ${h * 0.05}mm; background: ${accent}; min-height: ${h * 0.22}mm; display: flex; align-items: center; justify-content: center; box-sizing: border-box; }
.lx-cover .cv-split { position: absolute; left: 0; right: 0; bottom: 0; height: 38%; background: ${accent}; }
.lx-cover .cv-geo { position: absolute; inset: 0; opacity: .22;
  background-image: repeating-conic-gradient(from 22.5deg, ${accent} 0 12.5%, transparent 0 25%), radial-gradient(circle, ${accent} 18%, transparent 19%);
  background-size: 22mm 22mm, 22mm 22mm; }
.lx-cover .cv-letter { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-family: ${ft};
  font-size: ${h * 0.75}mm; line-height: 1; color: ${accent}; opacity: .18; }
.lx-cover .cv-shade { position: absolute; inset: 0; background: linear-gradient(to bottom, rgb(0 0 0 / 55%), rgb(0 0 0 / 5%) 45%, rgb(0 0 0 / 60%)); }
.lx-cover .cv-stripes { position: absolute; inset: 0; background: repeating-linear-gradient(135deg, transparent 0 9mm, ${accent} 9mm 10.5mm); opacity: .35; }
.lx-cover .cv-arch { position: absolute; left: 14%; right: 14%; top: 9%; bottom: 30%; border: 0.7mm solid ${accent}; border-radius: 50% 50% 0 0 / 30% 30% 0 0; }
.lx-cover .cv-grad { position: absolute; inset: 0; background: linear-gradient(160deg, ${bg} 10%, ${accent} 120%); }
.lx-cover .cv-acad-top { position: absolute; left: 0; right: 0; top: 0; height: ${h * 0.08}mm; background: ${accent}; }
.lx-cover .cv-acad-rule { position: absolute; left: 12%; right: 12%; top: 53%; border-top: 0.5mm solid ${accent}; }
.lx-cover.d-academic .cv-front .cv-content { justify-content: flex-start; padding-top: ${h * 0.2}mm; }
.lx-cover .cv-corner { position: absolute; width: ${h * 0.12}mm; height: ${h * 0.12}mm; border: 0 solid ${accent}; }
.lx-cover .cv-c1 { top: 5%; left: 7%; border-top-width: 1mm; border-left-width: 1mm; }
.lx-cover .cv-c2 { top: 5%; right: 7%; border-top-width: 1mm; border-right-width: 1mm; }
.lx-cover .cv-c3 { bottom: 5%; left: 7%; border-bottom-width: 1mm; border-left-width: 1mm; }
.lx-cover .cv-c4 { bottom: 5%; right: 7%; border-bottom-width: 1mm; border-right-width: 1mm; }
.lx-cover.d-minimal .cv-title { font-weight: 400; letter-spacing: .02em; }
.lx-cover.d-minimal .cv-front .cv-content { justify-content: center; }
.lx-cover.d-minimal .cv-auth { margin-top: ${h * 0.06}mm; }
`;
}

/**
 * Full wrap. `mediaUrl` maps an image id to a URL; `pages` is the interior
 * page count used for the spine.
 */
export function coverHtml(c: CoverSettings, g: CoverGeometry, text: CoverText, mediaUrl: (id: string) => string): string {
  const rtl = text.dir === 'rtl';
  const x = { first: g.bleed, spine: g.bleed + g.trimW, second: g.bleed + g.trimW + g.spine };
  const frontX = rtl ? x.first : x.second;
  const backX = rtl ? x.second : x.first;
  const img = c.imageId ? `<div class="cv-img" style="background-image:url('${mediaUrl(c.imageId)}')"></div>` : '';
  const ean = c.barcode ? isbnToEan13(text.isbn) : null;
  const marks = g.slug ? cropMarks(g) : '';
  const attrs = `lang="${text.lang}" dir="${text.dir}"`;
  return `<div class="lx-cover d-${c.design}" ${attrs}>
<div class="cv-art">
  <section class="cv-panel cv-back" style="left:${backX}mm">
    <div class="cv-content">
      ${text.title ? `<div class="cv-backtitle">${t(text.title)}</div>` : ''}
      ${text.backText ? `<div class="cv-backtext">${text.backText.split(/\n\s*\n/).map((p) => `<p>${t(p.trim())}</p>`).join('')}</div>` : ''}
    </div>
    ${ean ? `<div class="cv-barcode">${ean13Svg(ean)}</div>` : ''}
  </section>
  <section class="cv-panel cv-spine" style="left:${x.spine}mm">
    ${c.spineText && g.spine >= 4 ? `<div class="cv-spinetext"><span>${escapeHtml(text.title)}</span>${text.authors ? `<span class="cv-sp-auth">${escapeHtml(text.authors)}</span>` : ''}</div>` : ''}
  </section>
  <section class="cv-panel cv-front" style="left:${frontX}mm">
    ${img}${frontDecor(c.design, text, Boolean(c.imageId))}
    <div class="cv-content">
      <h1 class="cv-title">${t(text.title)}</h1>
      ${text.subtitle ? `<div class="cv-sub">${t(text.subtitle)}</div>` : ''}
      ${text.authors ? `<div class="cv-auth">${t(text.authors)}</div>` : ''}
      ${text.publisher ? `<div class="cv-pub">${t(text.publisher)}</div>` : ''}
    </div>
  </section>
</div>
${marks}
</div>`;
}

/** Corner crop marks at the trim and fold marks at both spine edges, in the slug. */
function cropMarks(g: CoverGeometry): string {
  const m = 5; // mark length, mm
  const gap = g.bleed + 1; // marks stop short of the bleed
  const o = g.slug + g.bleed; // trim origin
  const xs = [o, o + g.trimW, o + g.trimW + g.spine, o + 2 * g.trimW + g.spine];
  const ys = [o, o + g.trimH];
  const line = (l: number, tp: number, w: number, h: number) => `<div class="cv-crop" style="left:${l}mm;top:${tp}mm;width:${w}mm;height:${h}mm"></div>`;
  const out: string[] = [];
  for (const xv of xs) {
    // vertical marks above and below
    out.push(line(xv - 0.1, ys[0] - gap - m, 0.2, m), line(xv - 0.1, ys[1] + gap, 0.2, m));
  }
  for (const yv of ys) {
    out.push(line(xs[0] - gap - m, yv - 0.1, m, 0.2), line(xs[3] + gap, yv - 0.1, m, 0.2));
  }
  return out.join('');
}

/** Cover texts, falling back to the front matter and project settings. */
export function coverTextFor(
  c: CoverSettings,
  fm: { title: string; subtitle: string; authors: string; publisher: string; isbn: string },
  settings: { title: string; author: string },
  lang: string,
  dir: 'rtl' | 'ltr',
): CoverText {
  return {
    title: c.title || fm.title || settings.title,
    subtitle: c.subtitle || fm.subtitle,
    authors: c.authors || fm.authors || settings.author,
    publisher: c.publisher || fm.publisher,
    backText: c.backText,
    isbn: fm.isbn,
    lang, dir,
  };
}

/** Rough interior page count when the book has not been paginated yet (cover preview only). */
export function estimatePages(entries: number, columns: number, fontSize: number): number {
  const perPage = Math.max(4, Math.round((columns * 11 * 10) / Math.max(6, fontSize)));
  return Math.max(16, Math.ceil(entries / perPage) + 12);
}
