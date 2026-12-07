/**
 * Preload: exposes a minimal, typed bridge (window.lex) to the UI.
 * The UI never gets direct access to Node or the file system.
 */
import { contextBridge, ipcRenderer } from 'electron';
import type { LexBridge, LexEvent } from '../shared/api';

const bridge: LexBridge = {
  invoke: ((channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)) as LexBridge['invoke'],
  on(listener) {
    const fn = (_: unknown, e: LexEvent) => listener(e);
    ipcRenderer.on('lex:event', fn);
    return () => { ipcRenderer.removeListener('lex:event', fn); };
  },
  platform: process.platform,
};

contextBridge.exposeInMainWorld('lex', bridge);
