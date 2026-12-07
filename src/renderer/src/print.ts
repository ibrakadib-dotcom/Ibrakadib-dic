/**
 * Entry of the hidden print window used for PDF export.
 * Fetches the job from the main process, paginates it with the same engine
 * as the in-app preview, sets @page to the sheet size and reports back;
 * the main process then calls printToPDF.
 */
import './fonts';
import { loadPrintFonts } from './fonts';
import { buildPlan } from '@shared/layout/plan';
import { printCss } from '@shared/layout/printCss';
import { paginate } from './layout/paginator';
import { api } from './lib/api';
import { sourceLanguage } from '@shared/types';

async function run(): Promise<void> {
  const job = await api('print:job');
  if (!job) throw new Error('No print job');
  const { layout, options } = job;
  const plan = buildPlan({
    settings: job.settings, fields: job.fields, layout, frontMatter: job.frontMatter,
    entries: job.entries, media: job.media,
    includeFrontMatter: options.includeFrontMatter, includeIndexes: options.includeIndexes,
  });
  const style = document.createElement('style');
  style.textContent = printCss(layout);
  document.head.appendChild(style);
  document.documentElement.lang = sourceLanguage(job.settings);
  document.documentElement.dir = plan.bookDir;
  await loadPrintFonts([layout.fonts.arabic, layout.fonts.latin, 'Amiri', 'Noto Naskh Arabic', 'Noto Serif']);
  // Images must be decoded before measuring; they have explicit aspect ratios,
  // so this only guards against late paints in the PDF.
  const container = document.getElementById('book')!;
  container.className = 'lx-book';
  const result = await paginate({
    layout, plan, container,
    bleed: layout.pdf.bleed, cropMarks: layout.pdf.cropMarks,
    onProgress: (d, t) => void api('print:progress', d, t),
  });
  const page = document.createElement('style');
  page.textContent = `@page { size: ${result.sheet.width}mm ${result.sheet.height}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.lx-sheet { break-after: page } .lx-sheet:last-child { break-after: auto }`;
  document.head.appendChild(page);
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  await api('print:done', { ok: true, pages: result.pages.length, sheet: result.sheet });
}

run().catch((err: unknown) => {
  void api('print:done', { ok: false, error: String((err as Error)?.message ?? err), pages: 0, sheet: { width: 0, height: 0 } });
});
