/** AI settings as the UI sees them. API keys never leave the main process: the UI only learns whether one is set. */
import type { AiTask, Proposal } from './tasks';

export type AiProvider = 'claude' | 'openai' | 'ollama';
export const AI_PROVIDERS: AiProvider[] = ['claude', 'openai', 'ollama'];
export type AiEffort = 'low' | 'medium' | 'high';

export interface AiSettings {
  provider: AiProvider;
  models: Record<AiProvider, string>;
  ollamaUrl: string;
  /** Claude only: how much the model thinks before answering. */
  effort: AiEffort;
  hasKey: { claude: boolean; openai: boolean };
  /** Keys are encrypted with the operating system's keychain; false = kept for this session only. */
  keychain: boolean;
}

/** Sent to ai:saveSettings: a key string sets it, null removes it, absent keeps it. */
export interface AiSettingsInput extends Omit<AiSettings, 'hasKey' | 'keychain'> {
  keys?: { claude?: string | null; openai?: string | null };
}

export const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];

export const defaultAiSettings = (): Omit<AiSettings, 'hasKey' | 'keychain'> => ({
  provider: 'claude',
  models: { claude: 'claude-opus-5-5', openai: '', ollama: '' },
  ollamaUrl: 'http://localhost:11434',
  effort: 'medium',
});

export type AiErrorCode = 'noKey' | 'noModel' | 'auth' | 'rate' | 'network' | 'refused' | 'truncated' | 'badAnswer' | 'request' | 'api' | 'cancelled';

export interface AiFailure { error: string; code: AiErrorCode }

export interface AiRunOptions { langs?: string[]; overwrite?: boolean }

/** A stored suggestion waiting for review (from a batch run). */
export interface AiSuggestion {
  id: string;
  entryId: string;
  headword: string;
  task: AiTask;
  proposal: Proposal;
  provider: string;
  model: string;
  createdAt: string;
  /** The entry changed after the suggestion was made (its "before" values may be out of date). */
  stale: boolean;
}

export interface AiBatchProgress { done: number; total: number; /** Entries that needed nothing (not sent). */ skipped: number; suggestions: number; errors: number; lastError?: string; finished: boolean; cancelled?: boolean }
