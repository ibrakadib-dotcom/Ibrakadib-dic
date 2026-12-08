/**
 * AI on many entries: run one task over a scope (all, current results, one letter),
 * then review the suggestions entry by entry. Nothing is written until accepted;
 * accepting a batch is one undo step.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AI_TASKS, type AiTask } from '@shared/ai/tasks';
import type { AiBatchProgress, AiSettings, AiSuggestion } from '@shared/ai/settings';
import { targetLanguages } from '@shared/types';
import { api } from '../../lib/api';
import { langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';
import { ChangeList, kept, toReviewed, type ReviewedChange } from '../ai/ChangeList';

type Scope = 'all' | 'filtered' | 'chapter';
type Tab = 'run' | 'review';
interface Row { s: AiSuggestion; changes: ReviewedChange[] }
const PAGE = 100;

export function AiBatchDialog({ initialTab = 'run' }: { initialTab?: Tab }) {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const entries = useApp((s) => s.entries);
  const visibleIds = useApp((s) => s.visibleIds);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [task, setTask] = useState<AiTask>('translate');
  const [scope, setScope] = useState<Scope>(visibleIds ? 'filtered' : 'all');
  const [chapter, setChapter] = useState(entries[0]?.chapter ?? '');
  const [langs, setLangs] = useState<string[]>(targetLanguages(info.settings));
  const [overwrite, setOverwrite] = useState(false);
  const [progress, setProgress] = useState<AiBatchProgress | null>(null);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const running = !!progress && !progress.finished;
  const close = () => { if (!running) useApp.getState().setDialog(null); };

  useEffect(() => { void api('ai:settings').then(setSettings); }, []);
  useEffect(() => window.lex.on((e) => { if (e.type === 'ai-progress') setProgress(e.progress); }), []);
  const loadQueue = async () => setRows((await api('ai:suggestions')).map((s) => ({ s, changes: toReviewed(s.proposal.changes) })));
  useEffect(() => { if (tab === 'review') void loadQueue(); }, [tab]);

  const chapters = useMemo(() => [...new Set(entries.map((e) => e.chapter))], [entries]);
  const ids = useMemo(() => {
    if (scope === 'filtered' && visibleIds) return visibleIds;
    if (scope === 'chapter') return entries.filter((e) => e.chapter === chapter).map((e) => e.id);
    return entries.map((e) => e.id);
  }, [scope, visibleIds, entries, chapter]);

  const start = async () => {
    await useApp.getState().flush();
    setProgress({ done: 0, total: ids.length, skipped: 0, suggestions: 0, errors: 0, finished: false });
    setProgress(await api('ai:batch', task, ids, { langs: task === 'translate' || task === 'examples' ? langs : undefined, overwrite }));
  };

  const resolve = async (items: { id: string; changes: ReturnType<typeof kept> | null }[]) => {
    if (!items.length) return;
    setBusy(true);
    const changes = await api('ai:resolve', items);
    if (changes.length) {
      useApp.getState().pushBatch(changes, t('ai.undoLabel'));
      await useApp.getState().reloadList();
      const sel = useApp.getState().selectedId;
      if (sel && changes.some((c) => c.entryId === sel)) await useApp.getState().select(sel);
    }
    await loadQueue();
    setBusy(false);
  };

  const shown = rows?.slice(0, PAGE) ?? [];
  const provider = settings ? `${t(`ai.providers.${settings.provider}`)} · ${settings.models[settings.provider] || '—'}` : '';

  return (
    <Modal wide title={t('ai.batch.title')} onClose={close}
      footer={tab === 'run' ? <>
        {running
          ? <button type="button" className="btn" onClick={() => void api('ai:cancel')}>{t('ai.batch.cancel')}</button>
          : <button type="button" className="btn primary" disabled={!ids.length} onClick={() => void start()}>{t('ai.batch.start', { n: ids.length })}</button>}
        <span className="spacer" />
        <button type="button" className="btn" disabled={running} onClick={close}>{t('common.close')}</button>
      </> : <>
        <button type="button" className="btn primary" disabled={busy || !rows?.length}
          onClick={() => void resolve(shown.map((r) => ({ id: r.s.id, changes: kept(r.changes) })).filter((x) => x.changes.length))}>{t('ai.batch.acceptShown', { n: shown.filter((r) => kept(r.changes).length).length })}</button>
        <button type="button" className="btn" disabled={busy || !rows?.length} onClick={() => void resolve(shown.map((r) => ({ id: r.s.id, changes: null })))}>{t('ai.batch.rejectShown')}</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={close}>{t('common.close')}</button>
      </>}>
      <div className="tabs" role="tablist">
        {(['run', 'review'] as Tab[]).map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} className={tab === x ? 'on' : ''} disabled={running} onClick={() => setTab(x)}>
            {x === 'run' ? t('ai.batch.run') : t('ai.batch.review', { n: rows?.length ?? '…' })}
          </button>
        ))}
      </div>

      {tab === 'run' && (
        <div className="form ai-batch">
          <label className="field">
            <span className="field-label">{t('ai.batch.task')}</span>
            <select className="input" value={task} disabled={running} onChange={(e) => setTask(e.target.value as AiTask)}>
              {AI_TASKS.map((x) => <option key={x} value={x}>{t(`ai.tasks.${x}`)}</option>)}
            </select>
          </label>
          <div className="row scope-row">
            <span className="field-label">{t('bulk.scope')}</span>
            <div className="seg small" role="radiogroup">
              {(['all', 'filtered', 'chapter'] as Scope[]).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={scope === s} className={scope === s ? 'on' : ''} disabled={running || (s === 'filtered' && !visibleIds)}
                  onClick={() => setScope(s)}>{t(`bulk.scopes.${s}`)}</button>
              ))}
            </div>
            {scope === 'chapter' && <select className="input tiny" value={chapter} disabled={running} onChange={(e) => setChapter(e.target.value)} aria-label={t('bulk.scopes.chapter')}>
              {chapters.map((c) => <option key={c} value={c}>{c || '؟'}</option>)}</select>}
            <span className="muted">{t('bulk.inScope', { n: ids.length })}</span>
          </div>
          {(task === 'translate' || task === 'examples') && targetLanguages(info.settings).length > 1 && (
            <div className="row">
              <span className="field-label">{t('ai.batch.langs')}</span>
              {targetLanguages(info.settings).map((l) => (
                <label key={l} className="inline"><input type="checkbox" checked={langs.includes(l)} disabled={running}
                  onChange={(e) => setLangs(e.target.checked ? [...langs, l] : langs.filter((x) => x !== l))} /> {langName(t, l)}</label>
              ))}
            </div>
          )}
          {!['examples', 'synonyms', 'review', 'diacritize'].includes(task) && (
            <label className="inline"><input type="checkbox" checked={overwrite} disabled={running} onChange={(e) => setOverwrite(e.target.checked)} /> {t('ai.batch.overwrite')}</label>
          )}
          <p className="hint">{t('ai.batch.hint', { provider })}</p>
          {progress && (
            <div className="ai-progress" role="status">
              <progress max={Math.max(1, progress.total)} value={progress.done} />
              <span>{t('ai.batch.progress', { done: progress.done, total: progress.total, s: progress.suggestions })}</span>
              {progress.skipped > 0 && <span className="muted">{t('ai.batch.skipped', { n: progress.skipped })}</span>}
              {progress.errors > 0 && <span className="err">{t('ai.batch.errors', { n: progress.errors })} <span className="small" dir="auto">{progress.lastError}</span></span>}
              {progress.finished && (
                <span className="ok">{progress.cancelled ? t('ai.batch.cancelled') : t('ai.batch.finished')}
                  {progress.suggestions > 0 && <button type="button" className="btn small" onClick={() => setTab('review')}>{t('ai.batch.goReview')}</button>}</span>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'review' && (
        <div className="ai-queue">
          {rows && !rows.length && <p className="muted">{t('ai.batch.empty')}</p>}
          {rows && rows.length > PAGE && <p className="hint">{t('ai.batch.paged', { n: PAGE, total: rows.length })}</p>}
          {shown.map((r, i) => (
            <article key={r.s.id} className="queue-item">
              <header>
                <button type="button" className="link headword" lang="ar" onClick={() => void useApp.getState().select(r.s.entryId)}>{r.s.headword}</button>
                <span className="chip">{t(`ai.tasks.${r.s.task}`)}</span>
                {r.s.stale && <span className="warn small">{t('ai.batch.stale')}</span>}
                <span className="spacer" />
                <button type="button" className="btn small primary" disabled={busy || !kept(r.changes).length} onClick={() => void resolve([{ id: r.s.id, changes: kept(r.changes) }])}>{t('ai.acceptShort')}</button>
                <button type="button" className="btn small" disabled={busy} onClick={() => void resolve([{ id: r.s.id, changes: null }])}>{t('ai.reject')}</button>
              </header>
              <ChangeList changes={r.changes} fields={info.fields}
                onChange={(changes) => setRows((rs) => rs!.map((x, k) => (k === i ? { ...x, changes } : x)))} />
              {r.s.proposal.notes.length > 0 && <ul className="ai-notes">{r.s.proposal.notes.map((n, k) => <li key={k} dir="auto">{n}</li>)}</ul>}
            </article>
          ))}
        </div>
      )}
    </Modal>
  );
}
