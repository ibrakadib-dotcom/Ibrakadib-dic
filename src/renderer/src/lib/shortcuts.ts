/**
 * Customizable keyboard shortcuts.
 *
 * Combos are written "Mod+Shift+N", where Mod is Ctrl on Windows/Linux and
 * Cmd on macOS. Keys are read from KeyboardEvent.code, so shortcuts keep
 * working when an Arabic (or AZERTY) keyboard layout is active.
 */
import { isMac } from './api';

export type ActionId =
  | 'newEntry' | 'deleteEntry' | 'undo' | 'redo' | 'find' | 'nextEntry' | 'prevEntry' | 'addSense'
  | 'toggleKeyboard' | 'togglePreview' | 'toggleTheme' | 'quality' | 'stats' | 'settings'
  | 'newProject' | 'openProject' | 'statusDraft' | 'statusReview' | 'statusApproved'
  | 'layout' | 'frontMatter' | 'bookPreview' | 'exportBook' | 'fonts' | 'templates' | 'cover'
  | 'importData' | 'replace' | 'bulkField' | 'bulkScript'
  | 'aiBatch' | 'aiReview' | 'aiSettings' | 'history' | 'backups' | 'shareExport' | 'mergeWork';

export const DEFAULT_SHORTCUTS: Record<ActionId, string> = {
  newEntry: 'Mod+N',
  deleteEntry: 'Mod+Shift+Backspace',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  find: 'Mod+F',
  nextEntry: 'Alt+ArrowDown',
  prevEntry: 'Alt+ArrowUp',
  addSense: 'Mod+Shift+Enter',
  toggleKeyboard: 'Mod+K',
  togglePreview: 'Mod+Shift+P',
  toggleTheme: 'Mod+Shift+D',
  quality: 'F7',
  stats: 'F8',
  settings: 'Mod+,',
  newProject: 'Mod+Shift+N',
  openProject: 'Mod+O',
  statusDraft: 'Alt+1',
  statusReview: 'Alt+2',
  statusApproved: 'Alt+3',
  layout: 'Mod+Shift+L',
  frontMatter: 'Mod+Shift+M',
  bookPreview: 'F5',
  exportBook: 'Mod+E',
  fonts: 'Mod+Shift+F',
  templates: 'Mod+Shift+T',
  cover: 'Mod+Shift+B',
  importData: 'Mod+I',
  replace: 'Mod+Alt+F',
  bulkField: 'Mod+Shift+E',
  bulkScript: '',
  aiBatch: 'F9',
  aiReview: 'Shift+F9',
  aiSettings: '',
  history: 'Mod+Shift+H',
  backups: '',
  shareExport: '',
  mergeWork: '',
};

const STORAGE_KEY = 'ui.shortcuts';

export function loadShortcuts(): Record<ActionId, string> {
  try {
    return { ...DEFAULT_SHORTCUTS, ...(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<ActionId, string>>) };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

export function saveShortcuts(map: Record<ActionId, string>): void {
  const diff = Object.fromEntries(Object.entries(map).filter(([k, v]) => DEFAULT_SHORTCUTS[k as ActionId] !== v));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(diff));
}

const CODE_NAMES: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Space: 'Space',
};

/** Key token of an event, independent of keyboard layout. Null for bare modifier presses. */
function keyToken(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  if (e.code.startsWith('Key')) return e.code.slice(3);
  if (e.code.startsWith('Digit')) return e.code.slice(5);
  if (e.code.startsWith('Numpad') && /\d$/.test(e.code)) return e.code.slice(6);
  return CODE_NAMES[e.code] ?? e.key;
}

/** Combo string for a keyboard event, e.g. "Mod+Shift+N". */
export function comboFromEvent(e: KeyboardEvent): string | null {
  const key = keyToken(e);
  if (!key) return null;
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push('Mod');
  if (isMac() && e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** Human-readable combo for menus and the shortcuts dialog. */
export function displayCombo(combo: string): string {
  if (!combo) return '';
  if (isMac()) {
    return combo.replace('Mod+', '⌘').replace('Ctrl+', '⌃').replace('Alt+', '⌥').replace('Shift+', '⇧')
      .replace('ArrowDown', '↓').replace('ArrowUp', '↑').replace('Backspace', '⌫').replace('Enter', '↩');
  }
  return combo.replace('Mod', 'Ctrl').replace('ArrowDown', '↓').replace('ArrowUp', '↑');
}

/** Combos the browser handles natively inside text fields (undo/redo typing). */
export const NATIVE_IN_TEXT = new Set(['Mod+Z', 'Mod+Shift+Z', 'Mod+Y']);
