/**
 * IPC handlers: the only bridge between the UI and the project database.
 * Each handler corresponds to one method of LexApi (src/shared/api.ts).
 */
import { BrowserWindow, dialog, ipcMain, nativeImage, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { LexApi, LexChannel } from '@shared/api';
import type { ProjectInfo, UserTemplate } from '@shared/types';
import { Project } from './db/Project';
import { pushRecent, readRecent } from './recent';
import { buildJob } from './export/job';
import { jobFor, renderPdf, reportDone, reportProgress } from './export/pdf';
import { buildDocx } from './export/docx';
import { buildEpub } from './export/epub';
import { entriesToTable, tableToCsv, tableToXlsx } from '@shared/export/table';
import { EXPORT_EXT } from '@shared/layout/job';
import { TEMPLATE_EXT, parseTemplateFile, templateToFile } from '@shared/templates/file';
import type { LexEvent } from '@shared/api';
import type { MediaInfo } from '@shared/types';
import type { FontFaceInfo } from '@shared/fonts/registry';
import { FontError } from '@shared/fonts/sfnt';
import { ImportError } from '@shared/import/readers';
import { applyVersions, commitImport, readSource } from './import';
import { getAiSettings, saveAiSettings } from './ai/config';
import { cancelBatch, linkRelations, resolveSuggestions, runBatch, runOne, testConnection } from './ai/service';
import { backupDir, backupIfChanged, backupNow, listBackups, restoreFile, BACKUP_EVERY_MS } from './backup';
import { applyMerge, exportForSharing, openForMerge } from './share';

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
  closeProject();
  project = next;
  try { backupIfChanged(next); } catch { /* backups never block opening */ }
  pushRecent(path, next.settings.title || basename(path, '.lexproj'));
  return info(next);
}

export function closeProject(): void {
  if (project) try { backupIfChanged(project); } catch { /* never block closing */ }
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
  'entries:applyMany': (_w, items) => applyVersions(need(), items),
  'entries:saveMany': (_w, docs) => {
    const p = need();
    return p.tx(() => docs.map((doc) => {
      const before = p.getEntry(doc.id);
      return { entryId: doc.id, before, after: p.saveEntry(doc) };
    }));
  },

  'import:open': async (win, path) => {
    need();
    let file = path;
    if (!file) {
      const opts = {
        properties: ['openFile' as const],
        filters: [
          { name: 'Excel, CSV, Word', extensions: ['xlsx', 'xlsm', 'csv', 'tsv', 'txt', 'docx'] },
          { name: 'All files', extensions: ['*'] },
        ],
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    try {
      return readSource(file, new Uint8Array(readFileSync(file)));
    } catch (e) {
      return { error: (e as Error).message, code: e instanceof ImportError ? e.code : 'format' };
    }
  },
  'import:commit': (_w, req) => {
    const p = need();
    const result = commitImport(p, req);
    return { result, info: info(p) };
  },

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
  'templates:export': async (win, id) => {
    const t = [...need().listTemplates('interior'), ...need().listTemplates('cover')].find((x) => x.id === id);
    if (!t) return null;
    const dlg = { defaultPath: `${t.name.replace(/[\\/:*?"<>|]/g, '_')}.${TEMPLATE_EXT}`, filters: [{ name: 'Lexicon Studio template', extensions: [TEMPLATE_EXT] }] };
    const r = win ? await dialog.showSaveDialog(win, dlg) : await dialog.showSaveDialog(dlg);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, templateToFile(t), 'utf8');
    return r.filePath;
  },
  'templates:import': async (win, kind) => {
    const p = need();
    const opts = { properties: ['openFile' as const, 'multiSelections' as const], filters: [{ name: 'Lexicon Studio template', extensions: [TEMPLATE_EXT, 'json'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const added: UserTemplate[] = [];
    const errors: string[] = [];
    if (r.canceled) return { added, errors };
    for (const file of r.filePaths) {
      try {
        const t = parseTemplateFile(readFileSync(file, 'utf8'));
        if (t.kind !== kind) throw new Error('kind');
        added.push(p.saveTemplate(t));
      } catch (e) {
        errors.push(`${basename(file)}: ${(e as Error).message}`);
      }
    }
    return { added, errors };
  },

  'export:run': async (win, opts) => {
    const p = need();
    const ext = EXPORT_EXT[opts.format];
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
    if (opts.format === 'xlsx' || opts.format === 'csv') {
      const table = entriesToTable(job.entries, job.settings, job.fields);
      writeFileSync(r.filePath, opts.format === 'xlsx' ? tableToXlsx(table, job.frontMatter.title || job.settings.title) : tableToCsv(table));
      return { path: r.filePath, pages: job.entries.length, format: opts.format };
    }
    if (opts.format === 'epub') {
      writeFileSync(r.filePath, buildEpub(job, {
        assetsDir: join(__dirname, '../renderer/assets'),
        loadFont: (id) => p.fontData(id)?.data ?? null,
        loadMedia: (id) => { const m = p.getMedia(id); return m ? { mime: m.mime, data: m.data } : null; },
      }));
      return { path: r.filePath, pages: job.entries.length, format: 'epub' };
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

  'ai:settings': () => getAiSettings(),
  'ai:saveSettings': (_w, s) => saveAiSettings(s),
  'ai:test': () => testConnection(),
  'ai:run': (_w, task, doc, opts) => runOne(need(), task, doc, opts),
  'ai:batch': (win, task, ids, opts) => runBatch(need(), task, ids, opts, (progress) => sendTo(win, { type: 'ai-progress', progress })),
  'ai:cancel': () => cancelBatch(),
  'ai:suggestions': () => need().listSuggestions(),
  'ai:resolve': (_w, items) => resolveSuggestions(need(), items),
  'ai:link': (_w, doc) => linkRelations(need(), doc),

  'history:entry': (_w, id) => need().entryHistory(id),
  'history:deleted': () => need().deletedEntries(),
  'backup:list': () => listBackups(need()),
  'backup:now': (_w, label) => backupNow(need(), label),
  'backup:restore': (_w, file) => {
    const p = need();
    const path = p.path;
    backupNow(p, 'before restore');
    closeProject();
    restoreFile(file, path);
    return openProjectAt(path);
  },
  'backup:reveal': () => { void shell.openPath(backupDir(need())); },
  'share:export': async (win) => {
    const p = need();
    const opts = { title: 'Copy for another editor', defaultPath: `${basename(p.path, '.lexproj')} - copy.lexproj`, filters: FILTERS };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    const file = r.filePath.endsWith('.lexproj') ? r.filePath : `${r.filePath}.lexproj`;
    if (file === p.path) return null;
    exportForSharing(p, file);
    return file;
  },
  'share:open': async (win, path) => {
    const p = need();
    if (!path) {
      const opts = { properties: ['openFile' as const], filters: FILTERS };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      path = r.filePaths[0];
    }
    if (path === p.path) return { error: 'same' };
    try { return openForMerge(p, path); } catch (e) { return { error: (e as Error).message }; }
  },
  'share:apply': (_w, items) => {
    const changes = applyMerge(need(), items);
    return { changes, info: info(need()) };
  },

  'app:setTitle': (win, title) => { win?.setTitle(title); },
  'app:closeReady': (win) => { closeReady(win); },
  'app:reveal': (_w, path) => { shell.showItemInFolder(path); },
};

/** Periodic backup of the open project (only when it changed). */
setInterval(() => { if (project) try { backupIfChanged(project); } catch { /* disk full, etc.: try again next time */ } }, BACKUP_EVERY_MS).unref();

export function registerIpc(): void {
  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) => {
      callerId = event.sender.id;
      return (fn as (w: BrowserWindow | null, ...a: unknown[]) => unknown)(BrowserWindow.fromWebContents(event.sender), ...args);
    });
  }
}
