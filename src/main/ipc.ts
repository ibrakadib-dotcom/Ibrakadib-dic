/**
 * IPC handlers: the only bridge between the UI and the project database.
 * Each handler corresponds to one method of LexApi (src/shared/api.ts).
 */
import { BrowserWindow, dialog, ipcMain } from 'electron';
import { basename } from 'node:path';
import type { LexApi, LexChannel } from '@shared/api';
import type { ProjectInfo } from '@shared/types';
import { Project } from './db/Project';
import { pushRecent, readRecent } from './recent';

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
  return { path: p.path, settings: p.settings, fields: p.listFields() };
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

  'entries:list': () => need().listEntries(),
  'entries:get': (_w, id) => need().getEntry(id),
  'entries:getMany': (_w, ids) => need().getEntries(ids),
  'entries:save': (_w, doc) => need().saveEntry(doc),
  'entries:delete': (_w, id) => need().deleteEntry(id),
  'entries:search': (_w, q) => need().search(q),
  'entries:suggestTargets': (_w, text) => need().suggestTargets(text),

  'app:setTitle': (win, title) => { win?.setTitle(title); },
  'app:closeReady': (win) => { closeReady(win); },
};

export function registerIpc(): void {
  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, ...args) =>
      (fn as (w: BrowserWindow | null, ...a: unknown[]) => unknown)(BrowserWindow.fromWebContents(event.sender), ...args));
  }
}
