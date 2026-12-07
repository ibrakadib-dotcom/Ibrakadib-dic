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
