/**
 * Lexicon Studio — main process entry point.
 * Creates the window, registers IPC, and handles files opened from the OS
 * (double-click on a .lexproj, "Open with…").
 */
import { app, BrowserWindow, Menu, protocol, session, shell, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import type { LexEvent } from '@shared/api';
import { closeProject, currentProject, guardClose, openProjectAt, registerIpc } from './ipc';

// --user-data-dir=… (used by the tests) also moves the app's own files: recent projects, AI settings, backups.
const userDataArg = app.commandLine.getSwitchValue('user-data-dir');
if (userDataArg) app.setPath('userData', userDataArg);

// Images stored in the project file are served as lexmedia://media/<id>.
protocol.registerSchemesAsPrivileged([
  { scheme: 'lexmedia', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

function registerMediaProtocol(): void {
  protocol.handle('lexmedia', (req) => {
    const url = new URL(req.url);
    const id = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const p = currentProject();
    // Ids are content-addressed per project, so responses never change.
    const headers = { 'cache-control': 'max-age=31536000, immutable', 'access-control-allow-origin': '*' };
    if (url.host === 'font') {
      const f = p?.fontData(id);
      if (!f) return new Response('not found', { status: 404 });
      return new Response(Buffer.from(f.data), { headers: { ...headers, 'content-type': f.info.format === 'otf' ? 'font/otf' : 'font/ttf' } });
    }
    const m = p?.getMedia(id);
    if (!m) return new Response('not found', { status: 404 });
    return new Response(Buffer.from(m.data), { headers: { ...headers, 'content-type': m.mime } });
  });
}

let win: BrowserWindow | null = null;
let pendingFile: string | null = process.argv.find((a) => a.endsWith('.lexproj')) ?? null;

function send(e: LexEvent): void {
  win?.webContents.send('lex:event', e);
}

function openFromOs(path: string): void {
  if (!win || win.webContents.isLoading()) { pendingFile = path; return; }
  try {
    send({ type: 'project-opened', info: openProjectAt(path) });
  } catch (err) {
    console.error(err);
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: 'Lexicon Studio',
    backgroundColor: '#f7f5f0',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // The window only ever shows the app itself: a link or a dropped file must not
  // replace it with another page that would inherit the app's bridge.
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) {
      e.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.on('did-finish-load', () => {
    if (pendingFile) { const f = pendingFile; pendingFile = null; openFromOs(f); }
  });
  guardClose(win, send);
  win.on('closed', () => { win = null; });

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(__dirname, '../renderer/index.html'));
}

/**
 * The visible menu bar is drawn by the UI (so it follows the UI language and
 * direction). macOS still needs a native menu for the app name and for
 * copy/paste shortcuts to work in text fields.
 */
function buildNativeMenu(): void {
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return; }
  const cmd = (command: string) => () => send({ type: 'menu', command });
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { label: 'File', submenu: [
      { label: 'New Project…', accelerator: 'Cmd+Shift+N', click: cmd('project.new') },
      { label: 'Open Project…', accelerator: 'Cmd+O', click: cmd('project.open') },
      { type: 'separator' },
      { label: 'New Entry', accelerator: 'Cmd+N', click: cmd('entry.new') },
      { type: 'separator' },
      { label: 'Import from Excel / CSV / Word…', click: cmd('file.import') },
      { type: 'separator' },
      { label: 'Save a Copy for Another Editor…', click: cmd('file.share') },
      { label: 'Merge Work from a Copy…', click: cmd('file.merge') },
      { label: 'Backups…', click: cmd('file.backups') },
    ] },
    // No accelerators here: the window handles the (customizable) shortcuts itself.
    { label: 'Book', submenu: [
      { label: 'Page Layout…', click: cmd('book.layout') },
      { label: 'Front Matter…', click: cmd('book.frontMatter') },
      { label: 'Templates…', click: cmd('book.templates') },
      { label: 'Fonts…', click: cmd('book.fonts') },
      { label: 'Cover…', click: cmd('book.cover') },
      { type: 'separator' },
      { label: 'Book Preview', click: cmd('book.preview') },
      { label: 'Export…', click: cmd('book.export') },
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, { type: 'separator' },
      { label: 'Find and Replace…', click: cmd('edit.replace') },
      { label: 'Edit a Field in Many Entries…', click: cmd('edit.bulkField') },
      { label: 'Change Script (Latin ⇄ Adlam)…', click: cmd('edit.bulkScript') },
      { label: 'Entry History…', accelerator: 'Cmd+Shift+H', click: cmd('entry.history') },
    ] },
    { label: 'AI', submenu: [
      { label: 'Run AI on Entries…', accelerator: 'F9', click: cmd('tools.aiBatch') },
      { label: 'Review AI Suggestions…', accelerator: 'Shift+F9', click: cmd('tools.aiReview') },
      { label: 'AI Settings…', click: cmd('tools.aiSettings') },
    ] },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const file = argv.find((a) => a.endsWith('.lexproj'));
    if (file) openFromOs(file);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('open-file', (e, path) => { e.preventDefault(); openFromOs(path); });

  void app.whenReady().then(() => {
    // The app needs no camera, microphone, location, notifications or similar.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) =>
      done(permission === 'clipboard-sanitized-write'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
      permission === 'clipboard-sanitized-write');
    registerIpc();
    registerMediaProtocol();
    buildNativeMenu();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => {
    closeProject();
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', () => closeProject());
}
