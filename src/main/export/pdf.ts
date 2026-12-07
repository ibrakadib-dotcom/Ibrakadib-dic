/**
 * PDF export: a hidden window loads print.html, which paginates the job with
 * the same engine as the in-app preview; Chromium then prints it to PDF at
 * the exact sheet size (trim + bleed + crop-mark slug).
 */
import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import type { PrintJob, PrintResult } from '@shared/layout/job';

interface Pending { job: PrintJob; resolve: (r: PrintResult) => void; onProgress: (done: number, total: number) => void }
const pending = new Map<number, Pending>(); // webContents id → job

export function jobFor(webContentsId: number): PrintJob | null {
  return pending.get(webContentsId)?.job ?? null;
}

export function reportProgress(webContentsId: number, done: number, total: number): void {
  pending.get(webContentsId)?.onProgress(done, total);
}

export function reportDone(webContentsId: number, result: PrintResult): void {
  pending.get(webContentsId)?.resolve(result);
}

export async function renderPdf(job: PrintJob, onProgress: (done: number, total: number) => void): Promise<{ pdf: Buffer; pages: number; cover?: PrintResult['cover'] }> {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 1600,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      // Pagination yields to the event loop; hidden windows must not be throttled.
      backgroundThrottling: false,
    },
  });
  const id = win.webContents.id;
  try {
    const done = new Promise<PrintResult>((resolve) => pending.set(id, { job, resolve, onProgress }));
    if (process.env.ELECTRON_RENDERER_URL) await win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/print.html`);
    else await win.loadFile(join(__dirname, '../renderer/print.html'));
    const result = await done;
    if (!result.ok) throw new Error(result.error || 'Layout failed');
    const pdf = await win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      generateDocumentOutline: false,
      generateTaggedPDF: true,
    });
    return { pdf, pages: result.pages, cover: result.cover };
  } finally {
    pending.delete(id);
    win.destroy();
  }
}
