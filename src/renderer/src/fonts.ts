/** Fonts bundled with the app; used both by the UI and by printed pages. */
import '@fontsource/amiri/400.css';
import '@fontsource/amiri/700.css';
import '@fontsource/noto-naskh-arabic/400.css';
import '@fontsource/noto-naskh-arabic/700.css';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-serif/400.css';
import '@fontsource/noto-serif/700.css';
import '@fontsource/noto-serif/400-italic.css';
import '@fontsource/scheherazade-new/400.css';
import '@fontsource/scheherazade-new/700.css';
import '@fontsource/noto-sans-adlam/400.css';
import '@fontsource/noto-sans-adlam/700.css';
import { fontUrl, type FontFaceInfo } from '@shared/fonts/registry';

const registered = new Map<string, FontFace>();

/**
 * Make the project's imported faces available to the page (and so to the
 * paginator and to printing). Faces no longer in the project are removed.
 */
export async function registerProjectFonts(faces: FontFaceInfo[]): Promise<void> {
  const keep = new Set(faces.map((f) => f.id));
  for (const [id, ff] of registered) {
    if (!keep.has(id)) { document.fonts.delete(ff); registered.delete(id); }
  }
  await Promise.all(faces.filter((f) => !registered.has(f.id)).map(async (f) => {
    const ff = new FontFace(f.family, `url("${fontUrl(f.id)}")`, { weight: String(f.weight), style: f.style });
    registered.set(f.id, ff);
    document.fonts.add(ff);
    try { await ff.load(); } catch { /* a broken face falls back to the next family */ }
  }));
}

/**
 * Loads every face (all weights, styles and unicode-range subsets) of the
 * families a book uses before measuring text: layout depends on glyph metrics,
 * and a subset that arrives late would shift lines after they were placed.
 */
export async function loadPrintFonts(families: string[]): Promise<void> {
  const wanted = new Set(families.map((f) => f.replace(/['"]/g, '').toLowerCase()));
  const faces: FontFace[] = [];
  document.fonts.forEach((f) => { if (wanted.has(f.family.replace(/['"]/g, '').toLowerCase())) faces.push(f); });
  await Promise.all(faces.map((f) => f.load().catch(() => f)));
  await document.fonts.ready;
}

/** Every family a layout may use (body fonts, style overrides, fallbacks). */
export function bookFamilies(layout: { fonts: { arabic: string; latin: string }; styles: Record<string, { font?: string } | undefined> }): string[] {
  return [...new Set([layout.fonts.arabic, layout.fonts.latin, ...Object.values(layout.styles).map((s) => s?.font ?? ''),
    'Amiri', 'Noto Naskh Arabic', 'Noto Serif', 'Noto Sans Adlam', 'Scheherazade New'].filter(Boolean))];
}
