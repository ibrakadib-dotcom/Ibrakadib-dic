/**
 * AI assistant for the entry being edited: run a task, review the proposed
 * changes, accept the ones to keep. Accepted changes go through the normal
 * edit path (autosave, undo) and mark the entry with the AI flag until a
 * person marks it as reviewed.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AI_TASKS, applyChanges, type AiTask, type Proposal } from '@shared/ai/tasks';
import type { AiFailure } from '@shared/ai/settings';
import { useApp } from '../../stores/app';
import { api } from '../../lib/api';
import { ChangeList, kept, toReviewed, type ReviewedChange } from './ChangeList';

const isFailure = (r: Proposal | AiFailure): r is AiFailure => 'error' in r;

export function AiPanel() {
  const { t } = useTranslation();
  const doc = useApp((s) => s.doc)!;
  const info = useApp((s) => s.info)!;
  const [busy, setBusy] = useState<AiTask | null>(null);
  const [result, setResult] = useState<{ task: AiTask; changes: ReviewedChange[]; notes: string[] } | null>(null);
  const [error, setError] = useState<AiFailure | null>(null);
  const [open, setOpen] = useState(false);

  const run = async (task: AiTask) => {
    setBusy(task); setError(null); setResult(null);
    const r = await api('ai:run', task, doc, {});
    setBusy(null);
    if (isFailure(r)) { setError(r); return; }
    setResult({ task, changes: toReviewed(r.changes), notes: r.notes });
  };

  const accept = async () => {
    if (!result) return;
    const changes = kept(result.changes);
    if (changes.length) {
      const cur = useApp.getState().doc!;
      const next = await api('ai:link', applyChanges(cur, changes, info.settings));
      useApp.getState().edit(() => next);
    }
    setResult(null);
  };

  const markReviewed = () => useApp.getState().edit((d) => ({ ...d, aiFlag: false }));

  return (
    <section className={`card ai-panel ${open || result || busy || error ? 'open' : ''}`} aria-label={t('ai.panel')}>
      <div className="ai-bar">
        <button type="button" className="ai-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>✦ {t('ai.panel')}</button>
        {doc.aiFlag && (
          <span className="ai-flag-note">
            {t('ai.flagged')}
            <button type="button" className="btn small" onClick={markReviewed}>{t('ai.markReviewed')}</button>
          </span>
        )}
      </div>
      {(open || busy) && (
        <div className="ai-tasks" role="toolbar" aria-label={t('ai.panel')}>
          {AI_TASKS.map((task) => (
            <button key={task} type="button" className="btn small" data-task={task} disabled={!!busy || !doc.headword.trim()} onClick={() => void run(task)}>
              {busy === task ? <span className="spinner" aria-hidden /> : null}{t(`ai.tasks.${task}`)}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="err" role="alert">
          {t(`ai.errors.${error.code}`, { defaultValue: t('ai.errors.api') })} <span className="muted small" dir="auto">{error.error}</span>
          {['noKey', 'auth', 'noModel'].includes(error.code) && (
            <button type="button" className="btn small" onClick={() => useApp.getState().setDialog('aiSettings')}>{t('ai.openSettings')}</button>
          )}
        </p>
      )}
      {result && (
        <div className="ai-result">
          <h4>{t(`ai.tasks.${result.task}`)}</h4>
          {result.changes.length === 0 && result.notes.length === 0 && <p className="ok">{t(result.task === 'review' ? 'ai.reviewClean' : 'ai.nothing')}</p>}
          <ChangeList changes={result.changes} fields={info.fields} onChange={(changes) => setResult({ ...result, changes })} />
          {result.notes.length > 0 && <ul className="ai-notes">{result.notes.map((n, i) => <li key={i} dir="auto">{n}</li>)}</ul>}
          <div className="row">
            {result.changes.length > 0 && (
              <button type="button" className="btn primary small" disabled={!kept(result.changes).length} onClick={() => void accept()}>
                {t('ai.accept', { n: kept(result.changes).length })}
              </button>
            )}
            <button type="button" className="btn small" onClick={() => setResult(null)}>{result.changes.length ? t('ai.reject') : t('common.close')}</button>
          </div>
          <p className="hint">{t('ai.reviewHint')}</p>
        </div>
      )}
    </section>
  );
}
