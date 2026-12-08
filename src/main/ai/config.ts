/**
 * AI configuration, stored per user (not in the project file, so a shared
 * project never carries anyone's API key). Keys are encrypted with Electron's
 * safeStorage (macOS Keychain, Windows DPAPI, libsecret on Linux). Where no
 * keychain is available a key is kept in memory for the session only.
 */
import { app, safeStorage } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultAiSettings, type AiProvider, type AiSettings, type AiSettingsInput } from '@shared/ai/settings';

type KeyProvider = 'claude' | 'openai';
interface Stored extends ReturnType<typeof defaultAiSettings> { keys?: Partial<Record<KeyProvider, string>> }

const file = () => join(app.getPath('userData'), 'ai-settings.json');
const sessionKeys: Partial<Record<KeyProvider, string>> = {};

function read(): Stored {
  try {
    if (existsSync(file())) {
      const s = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Stored>;
      const d = defaultAiSettings();
      return { ...d, ...s, models: { ...d.models, ...s.models } };
    }
  } catch { /* corrupt: defaults */ }
  return defaultAiSettings();
}

/** A real keychain: on Linux without a secret service Electron falls back to a fixed key ("basic_text"), which is not protection. */
const keychain = () => safeStorage.isEncryptionAvailable()
  && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');

export function getKey(p: AiProvider): string | null {
  if (p === 'ollama') return null;
  if (sessionKeys[p]) return sessionKeys[p]!;
  const enc = read().keys?.[p];
  if (!enc || !keychain()) return null;
  try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); } catch { return null; }
}

export function getAiSettings(): AiSettings {
  const { keys: _keys, ...s } = read();
  return { ...s, hasKey: { claude: !!getKey('claude'), openai: !!getKey('openai') }, keychain: keychain() };
}

export function saveAiSettings(input: AiSettingsInput): AiSettings {
  const cur = read();
  const keys = { ...cur.keys };
  for (const p of ['claude', 'openai'] as const) {
    const v = input.keys?.[p];
    if (v === undefined) continue;
    delete sessionKeys[p];
    delete keys[p];
    if (v && v.trim()) {
      if (keychain()) keys[p] = safeStorage.encryptString(v.trim()).toString('base64');
      else sessionKeys[p] = v.trim();
    }
  }
  const next: Stored = {
    provider: input.provider, models: input.models, ollamaUrl: input.ollamaUrl.trim() || defaultAiSettings().ollamaUrl,
    effort: input.effort, keys,
  };
  writeFileSync(file(), JSON.stringify(next, null, 2), { mode: 0o600 });
  return getAiSettings();
}
