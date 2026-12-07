/**
 * Entry of the hidden print window used for PDF export.
 * Fetches the job from the main process, then either paginates the book with
 * the same engine as the in-app preview, or draws the cover wrap (whose spine
 * width depends on the page count, so the book may be paginated first).
 * Sets @page to the sheet size and reports back; the main process then
 * calls printToPDF.
 */
import './fonts';
import { bookFamilies, loadPrintFonts, registerProjectFonts } from './fonts';
import { buildPlan } from '@shared/layout/plan';
import { printCss } from '@shared/layout/printCss';
import { coverCss, coverGeometry, coverHtml, coverTextFor } from '@shared/layout/cover';
import { mediaUrl } from '@shared/layout/entryHtml';
import type { PrintJob } from '@shared/layout/job';
import { paginate } from './layout/paginator';
import { api } from './lib/api';
import { sourceLanguage } from '@shared/types';
import { isRtlLanguage } from '@shared/lang/sortKey';

function addStyle(css: string): void {
  const s = document.createElement('style');
  s.textContent = css;
  document.head.appendChild(s);
}

/** Paginate the book into `container`; returns the number of pages. */
async function layoutBook(job: PrintJob, container: HTMLElement, progress: boolean) {
  const { layout, options } = job;
  const plan = buildPlan({
    settings: job.settings, fields: job.fields, layout, frontMatter: job.frontMatter,
    entries: job.entries, media: job.media,
    includeFrontMatter: options.includeFrontMatter, includeIndexes: options.includeIndexes,
  });
  addStyle(printCss(layout));
  document.documentElement.dir = plan.bookDir;
  container.className = 'lx-book';
  return paginate({
    layout, plan, container,
    bleed: layout.pdf.bleed, cropMarks: layout.pdf.cropMarks,
    onProgress: progress ? (d, t) => void api('print:progress', d, t) : undefined,
  });
}

async function run(): Promise<void> {
  const job = await api('print:job');
  if (!job) throw new Error('No print job');
  const src = sourceLanguage(job.settings);
  document.documentElement.lang = src;
  await registerProjectFonts(job.fonts);
  await loadPrintFonts([...bookFamilies(job.layout), job.cover.fonts.title, job.cover.fonts.text]);
  const container = document.getElementById('book')!;

  if (job.options.format === 'cover') {
    let pages = job.cover.pageCount ?? 0;
    if (!pages) {
      const r = await layoutBook(job, container, true);
      pages = r.pages.length;
      container.replaceChildren();
    }
    const c = job.cover;
    const g = coverGeometry(job.layout.page, c, pages);
    const dir = isRtlLanguage(src) ? 'rtl' : 'ltr';
    if (c.imageId) {
      const im = new Image();
      im.src = mediaUrl(c.imageId);
      await im.decode().catch(() => undefined); // cached for the CSS background below
    }
    addStyle(coverCss(c, g));
    container.className = '';
    container.innerHTML = coverHtml(c, g, coverTextFor(c, job.frontMatter, job.settings, src, dir), mediaUrl);
    addStyle(`@page { size: ${g.sheetW}mm ${g.sheetH}mm; margin: 0 } html, body { margin: 0; padding: 0 }`);
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await api('print:done', { ok: true, pages: 1, sheet: { width: g.sheetW, height: g.sheetH }, cover: { pages, spine: g.spine } });
    return;
  }

  const result = await layoutBook(job, container, true);
  addStyle(`@page { size: ${result.sheet.width}mm ${result.sheet.height}mm; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff }
.lx-sheet { break-after: page } .lx-sheet:last-child { break-after: auto }`);
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  await api('print:done', { ok: true, pages: result.pages.length, sheet: result.sheet });
}

run().catch((err: unknown) => {
  void api('print:done', { ok: false, error: String((err as Error)?.message ?? err), pages: 0, sheet: { width: 0, height: 0 } });
});
