/**
 * Merge the work of another editor from a copy of the project: added, changed and
 * deleted entries are listed; conflicts (changed on both sides) are decided one by one.
 * Applying is one undo step.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDoc } from '@shared/types';
import type { MergeItem, MergeKind, MergePlan, MergeResolution } from '@shared/merge';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

const KINDS: MergeKind[] = ['conflict', 'duplicate', 'added', 'updated', 'deleted', 'restored'];
const CHOICES: Record<MergeKind, MergeResolution[]> = {
  conflict: ['mine', 'theirs', 'both'],
  duplicate: ['both', 'theirs', 'mine'],
  added: ['theirs', 'skip'],
  updated: ['theirs', 'skip'],
  deleted: ['theirs', 'skip'],
  restored: ['theirs', 'skip'],
};

const gist = (d: EntryDoc | null) => (d ? d.senses.map((s) => s.translations.map((t) => t.text).filter(Boolean).join(', ')).filter(Boolean).join(' · ') || '—' : '—');

export function MergeDialog() {
  const { t } = useTranslation();
  const [plan, setPlan] = useState<(MergePlan & { file: string; title: string }) | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const close = () => { if (!busy) useApp.getState().setDialog(null); };

  const pick = async () => {
    setError('');
    await useApp.getState().flush();
    const r = await api('share:open');
    if (!r) return;
    if ('error' in r) { setError(r.error === 'same' ? t('merge.same') : r.error); return; }
    setPlan(r);
  };

  const setRes = (id: string, resolution: MergeResolution) => setPlan((p) => p && { ...p, items: p.items.map((x) => (x.id === id ? { ...x, resolution } : x)) });
  const setAll = (kind: MergeKind, resolution: MergeResolution) => setPlan((p) => p && { ...p, items: p.items.map((x) => (x.kind === kind ? { ...x, resolution } : x)) });

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    const r = await api('share:apply', plan.items);
    await useApp.getState().setInfo(r.info);
    if (r.changes.length) useApp.getState().pushBatch(r.changes, t('merge.undoLabel', { title: plan.title }));
    await useApp.getState().reloadList();
    setDone(r.changes.length);
    setBusy(false);
  };

  const groups = plan ? KINDS.map((k) => ({ kind: k, items: plan.items.filter((x) => x.kind === k) })).filter((g) => g.items.length) : [];

  return (
    <Modal wide title={t('merge.title')} onClose={close}
      footer={<>
        {!plan && <button type="button" className="btn primary" onClick={() => void pick()}>{t('merge.pick')}</button>}
        {plan && done === null && <button type="button" className="btn primary" disabled={busy || !plan.items.length} onClick={() => void apply()}>{t('merge.apply')}</button>}
        <span className="spacer" />
        <button type="button" className="btn" disabled={busy} onClick={close}>{t('common.close')}</button>
      </>}>
      {!plan && <p className="hint">{t('merge.hint')}</p>}
      {error && <p className="err">{error}</p>}
      {plan && (
        <div className="merge">
          <p>
            <strong dir="auto">{plan.title}</strong> — {plan.related ? t('merge.related') : <span className="warn">{t('merge.unrelated')}</span>}
            {' '}<span className="muted">{t('merge.unchanged', { n: plan.unchanged })}</span>
          </p>
          {done !== null && <p className="ok" role="status">{t('merge.done', { n: done })}</p>}
          {!plan.items.length && <p className="ok">{t('merge.nothing')}</p>}
          {groups.map((g) => (
            <section key={g.kind} className={`merge-group k-${g.kind}`}>
              <header>
                <h3>{t(`merge.kinds.${g.kind}`, { n: g.items.length })}</h3>
                <span className="spacer" />
                <span className="muted small">{t('merge.all')}</span>
                {CHOICES[g.kind].map((c) => <button key={c} type="button" className="btn small" disabled={done !== null} onClick={() => setAll(g.kind, c)}>{t(`merge.res.${c}`)}</button>)}
              </header>
              <ul>
                {g.items.slice(0, 300).map((it: MergeItem) => (
                  <li key={it.id}>
                    <span className="headword" lang="ar">{it.headword}</span>
                    {(g.kind === 'conflict' || g.kind === 'duplicate' || g.kind === 'updated') ? (
                      <span className="sides">
                        <span><em>{t('merge.mine')}</em> <span dir="auto">{it.mineDeleted ? t('merge.deletedMark') : gist(it.mine)}</span></span>
                        <span><em>{t('merge.theirs')}</em> <span dir="auto">{it.theirsDeleted ? t('merge.deletedMark') : gist(it.theirs)}</span></span>
                      </span>
                    ) : <span className="sides" dir="auto">{gist(it.theirs)}</span>}
                    <select className="input tiny" value={it.resolution} disabled={done !== null} onChange={(e) => setRes(it.id, e.target.value as MergeResolution)} aria-label={it.headword}>
                      {CHOICES[g.kind].map((c) => <option key={c} value={c}>{t(`merge.res.${c}`)}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Modal>
  );
}
