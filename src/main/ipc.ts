/**
 * IPC handlers: the only bridge between the UI and the project database.
 * Each handler corresponds to one method of LexApi (src/shared/api.ts).
 */
import { BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { LexApi, LexChannel } from '@shared/api';
import type { ProjectInfo } from '@shared/types';
import { Project } from './db/Project';
import { pushRecent, readRecent } from './recent';
import { buildJob } from './export/job';
import { jobFor, renderPdf, reportDone, reportProgress } from './export/pdf';
import { buildDocx } from './export/docx';
import type { LexEvent } from '@shared/api';
import type { MediaInfo } from '@shared/types';
import type { FontFaceInfo } from '@shared/fonts/registry';
import { FontError } from '@shared/fonts/sfnt';

let project: Project | null = null;

/** Windows whose UI confirmed that pending edits are saved. */
const readyToClose = new WeakSet<BrowserWindow>();

function closeReady(win: BrowserWindow | null): void {
  if (!win) return;
  readyToClose.add(win);
  win.close();
}

/**
 * Before a window closes, ask its UI to save pending edits (autosave runs
 * after a short pause). Falls back to closing after 3 s if the UI hangs.
 */
export function guardClose(win: BrowserWindow, send: (e: import('@shared/api').LexEvent) => void): void {
  win.on('close', (e) => {
    if (readyToClose.has(win) || win.webContents.isCrashed()) return;
    e.preventDefault();
    send({ type: 'menu', command: 'app.prepareClose' });
    setTimeout(() => closeReady(win), 3000);
  });
}

export function currentProject(): Project | null {
  return project;
}

function info(p: Project): ProjectInfo {
  return { path: p.path, settings: p.settings, fields: p.listFields(), layout: p.layout, frontMatter: p.frontMatter, cover: p.cover, fonts: p.listFonts() };
}

function need(): Project {
  if (!project) throw new Error('No project is open');
  return project;
}

const FILTERS = [{ name: 'Lexicon Studio', extensions: ['lexproj'] }];

/** Open a project file, closing the current one. */
export function openProjectAt(path: string): ProjectInfo {
  const next = Project.open(path);
  project?.close();
  project = next;
  pushRecent(path, next.settings.title || basename(path, '.lexproj'));
  return info(next);
}

export function closeProject(): void {
  project?.close();
  project = null;
}

type Handlers = { [C in LexChannel]: (win: BrowserWindow | null, ...args: Parameters<LexApi[C]>) => Awaited<ReturnType<LexApi[C]>> | ReturnType<LexApi[C]> };

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

const sendTo = (win: BrowserWindow | null, e: LexEvent) => win?.webContents.send('lex:event', e);

/** The window whose IPC call is being handled (the print window calls print:*). */
let callerId = 0;

const handlers: Handlers = {
  'project:new': async (win, settings) => {
    const opts = { title: 'New dictionary', defaultPath: `${settings.title || 'dictionary'}.lexproj`, filters: FILTERS };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    const path = r.filePath.endsWith('.lexproj') ? r.filePath : `${r.filePath}.lexproj`;
    const { existsSync, rmSync } = await import('node:fs');
    // Close first: the user may be overwriting the project that is open right now.
    project?.close();
    project = null;
    // The save dialog already asked the user to confirm overwriting.
    for (const suffix of ['', '-wal', '-shm']) if (existsSync(path + suffix)) rmSync(path + suffix);
    project = Project.create(path, settings);
    pushRecent(path, settings.title || basename(path, '.lexproj'));
    return info(project);
  },
  'project:open': async (win, path) => {
    if (!path) {
      const opts = { properties: ['openFile' as const], filters: FILTERS };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      path = r.filePaths[0];
    }
    return openProjectAt(path);
  },
  'project:close': () => closeProject(),
  'project:current': () => (project ? info(project) : null),
  'project:recent': () => readRecent(),
  'project:updateSettings': (_w, settings) => {
    const p = need();
    p.updateSettings(settings);
    pushRecent(p.path, settings.title || basename(p.path, '.lexproj'));
    return info(p);
  },
  'project:saveFields': (_w, fields) => {
    need().saveFields(fields);
    return info(need());
  },
  'project:stats': () => need().stats(),
  'project:quality': () => need().quality(),
  'project:saveLayout': (_w, layout) => { need().saveLayout(layout); return info(need()); },
  'project:saveFrontMatter': (_w, fm) => { need().saveFrontMatter(fm); return info(need()); },
  'project:chapters': () => need().chapters(),

  'entries:list': () => need().listEntries(),
  'entries:get': (_w, id) => need().getEntry(id),
  'entries:getMany': (_w, ids) => need().getEntries(ids),
  'entries:save': (_w, doc) => need().saveEntry(doc),
  'entries:delete': (_w, id) => need().deleteEntry(id),
  'entries:search': (_w, q) => need().search(q),
  'entries:suggestTargets': (_w, text) => need().suggestTargets(text),
  'entries:loadAll': (_w, ids) => need().loadAllEntries(ids),

  'media:import': async (win) => {
    const p = need();
    const opts = { properties: ['openFile' as const, 'multiSelections' as const], filters: [{ name: 'Images', extensions: Object.keys(IMAGE_TYPES) }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled) return [];
    const out: MediaInfo[] = [];
    for (const file of r.filePaths) {
      const ext = file.split('.').pop()!.toLowerCase();
      const data = readFileSync(file);
      const size = nativeImage.createFromBuffer(data).getSize();
      if (!size.width) continue; // unreadable image
      out.push(p.addMedia(new Uint8Array(data), IMAGE_TYPES[ext] ?? 'image/png', size.width, size.height));
    }
    return out;
  },
  'media:info': (_w, ids) => ids.map((id) => need().mediaInfo(id)).filter((m): m is MediaInfo => m !== null),

  'fonts:import': async (win) => {
    const p = need();
    const opts = { properties: ['openFile' as const, 'multiSelections' as const], filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const added: FontFaceInfo[] = [];
    const errors: { file: string; code: string; message: string }[] = [];
    if (!r.canceled) {
      for (const file of r.filePaths) {
        try {
          added.push(p.addFont(new Uint8Array(readFileSync(file))));
        } catch (e) {
          errors.push({ file: basename(file), code: e instanceof FontError ? e.code : 'invalid', message: (e as Error).message });
        }
      }
    }
    return { info: info(p), added, errors };
  },
  'fonts:delete': (_w, id) => { need().deleteFont(id); return info(need()); },
  'fonts:missing': (_w, id, text) => need().fontMissing(id, text),
  'project:saveCover': (_w, c) => { need().saveCover(c); return info(need()); },
  'templates:list': (_w, kind) => need().listTemplates(kind),
  'templates:save': (_w, t) => need().saveTemplate(t),
  'templates:delete': (_w, id) => { need().deleteTemplate(id); },

  'export:run': async (win, opts) => {
    const p = need();
    const ext = opts.format === 'docx' ? 'docx' : 'pdf';
    const base = (p.frontMatter.title || p.settings.title || 'dictionary').replace(/[\\/:*?"<>|]/g, '_')
      + (opts.format === 'cover' ? '-cover' : '');
    const dlg = { defaultPath: `${base}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] };
    const r = win ? await dialog.showSaveDialog(win, dlg) : await dialog.showSaveDialog(dlg);
    if (r.canceled || !r.filePath) return null;
    const job = buildJob(p, opts);
    if (opts.format === 'pdf' || opts.format === 'cover') {
      const { pdf, pages, cover } = await renderPdf(job, (done, total) => sendTo(win, { type: 'export-progress', done, total, stage: 'layout' }));
      writeFileSync(r.filePath, pdf);
      return { path: r.filePath, pages, format: opts.format, cover };
    }
    sendTo(win, { type: 'export-progress', done: 0, total: 1, stage: 'docx' });
    const data = await buildDocx(job, (id) => {
      const m = p.getMedia(id);
      return m ? { info: m, data: m.data } : null;
    }, (id) => p.fontData(id)?.data ?? null);
    writeFileSync(r.filePath, data);
    return { path: r.filePath, pages: 0, format: 'docx' };
  },
  'print:job': () => jobFor(callerId),
  'print:progress': (_w, done, total) => reportProgress(callerId, done, total),
  'print:done': (_w, result) => reportDone(callerId, result),

  'app:setTitle': (win, title) => { win?.setTitle(title); },
  'app:closeReady': (win) => { closeReady(win); },
  'app:reveal': (_w, path) => { shell.showItemInFolder(path); },
};

export function registerIpc(): void {
  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) => {
      callerId = event.sender.id;
      return (fn as (w: BrowserWindow | null, ...a: unknown[]) => unknown)(BrowserWindow.fromWebContents(event.sender), ...args);
    });
  }
}
