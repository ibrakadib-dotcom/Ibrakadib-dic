/** Typed access to the main-process API exposed by the preload script. */
import type { LexApi, LexBridge, LexChannel } from '@shared/api';

declare global {
  interface Window { lex: LexBridge }
}

export function api<C extends LexChannel>(channel: C, ...args: Parameters<LexApi[C]>): ReturnType<LexApi[C]> {
  return window.lex.invoke(channel, ...args);
}

export const isMac = () => window.lex?.platform === 'darwin';
