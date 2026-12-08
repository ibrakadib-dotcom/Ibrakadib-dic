/**
 * AI settings: provider (Claude, OpenAI, or a local Ollama model), API key,
 * model and depth. Keys are sent once to the main process, which stores them
 * encrypted with the system keychain; the UI never reads them back.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AI_PROVIDERS, CLAUDE_MODELS, type AiEffort, type AiProvider, type AiSettings } from '@shared/ai/settings';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function AiSettingsDialog() {
  const { t } = useTranslation();
  const close = () => useApp.getState().setDialog(null);
  const [s, setS] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { void api('ai:settings').then(setS); }, []);
  if (!s) return null;
  const p = s.provider;
  const needsKey = p !== 'ollama';

  const save = async (removeKey = false) => {
    const keys = needsKey && (key.trim() || removeKey) ? { [p]: removeKey ? null : key.trim() } : undefined;
    const next = await api('ai:saveSettings', { provider: s.provider, models: s.models, ollamaUrl: s.ollamaUrl, effort: s.effort, keys });
    setS(next); setKey('');
    return next;
  };

  const runTest = async () => {
    setBusy(true); setTest(null);
    await save();
    const r = await api('ai:test');
    setBusy(false);
    if ('ok' in r) {
      setModels(r.models);
      setTest({ ok: true, text: t('ai.settings.testOk', { n: r.models.length }) });
    } else setTest({ ok: false, text: `${t(`ai.errors.${r.code}`, { defaultValue: t('ai.errors.api') })} ${r.error}` });
  };

  const suggestions = p === 'claude' ? [...new Set([...CLAUDE_MODELS, ...models.filter((m) => m.startsWith('claude'))])] : models;

  return (
    <Modal title={t('ai.settings.title')} onClose={close}
      footer={<>
        <button type="button" className="btn" disabled={busy} onClick={() => void runTest()}>{busy ? '…' : t('ai.settings.test')}</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" onClick={() => void save().then(close)}>{t('common.save')}</button>
      </>}>
      <div className="ai-settings">
        <div className="seg" role="radiogroup" aria-label={t('ai.settings.provider')}>
          {AI_PROVIDERS.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={p === x} className={p === x ? 'on' : ''}
              onClick={() => { setS({ ...s, provider: x as AiProvider }); setModels([]); setTest(null); }}>{t(`ai.providers.${x}`)}</button>
          ))}
        </div>
        <p className="hint">{t(`ai.settings.about.${p}`)}</p>

        {needsKey && (
          <label className="field">
            <span className="field-label">{t('ai.settings.key')}</span>
            <span className="row">
              <input className="input" type="password" autoComplete="off" spellCheck={false} dir="ltr" value={key}
                placeholder={s.hasKey[p as 'claude' | 'openai'] ? t('ai.settings.keySaved') : p === 'claude' ? 'sk-ant-…' : 'sk-…'}
                onChange={(e) => setKey(e.target.value)} aria-label={t('ai.settings.key')} />
              {s.hasKey[p as 'claude' | 'openai'] && <button type="button" className="btn small" onClick={() => void save(true)}>{t('ai.settings.removeKey')}</button>}
            </span>
            <span className="hint">{s.keychain ? t('ai.settings.keychain') : t('ai.settings.noKeychain')}</span>
          </label>
        )}
        {p === 'ollama' && (
          <label className="field">
            <span className="field-label">{t('ai.settings.ollamaUrl')}</span>
            <input className="input" dir="ltr" value={s.ollamaUrl} onChange={(e) => setS({ ...s, ollamaUrl: e.target.value })} />
          </label>
        )}
        <label className="field">
          <span className="field-label">{t('ai.settings.model')}</span>
          <input className="input" dir="ltr" list="ai-models" value={s.models[p]} placeholder={p === 'ollama' ? 'qwen3:8b' : ''}
            onChange={(e) => setS({ ...s, models: { ...s.models, [p]: e.target.value.trim() } })} aria-label={t('ai.settings.model')} />
          <datalist id="ai-models">{suggestions.map((m) => <option key={m} value={m} />)}</datalist>
          {p !== 'claude' && !s.models[p] && <span className="hint">{t('ai.settings.pickModel')}</span>}
        </label>
        {p === 'claude' && (
          <div className="field">
            <span className="field-label">{t('ai.settings.effort')}</span>
            <div className="seg" role="radiogroup" aria-label={t('ai.settings.effort')}>
              {(['low', 'medium', 'high'] as AiEffort[]).map((e) => (
                <button key={e} type="button" role="radio" aria-checked={s.effort === e} className={s.effort === e ? 'on' : ''}
                  onClick={() => setS({ ...s, effort: e })}>{t(`ai.settings.efforts.${e}`)}</button>
              ))}
            </div>
          </div>
        )}
        {test && <p className={test.ok ? 'ok' : 'err'} role="status">{test.text}</p>}
        <p className="hint privacy">{t(p === 'ollama' ? 'ai.settings.privacyLocal' : 'ai.settings.privacy')}</p>
      </div>
    </Modal>
  );
}
