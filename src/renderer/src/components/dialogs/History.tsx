/**
 * Version history of the current entry (every save is kept) with restore,
 * and the recycle bin of deleted entries. Restoring is an ordinary save, so it can be undone.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDoc, EntryVersion } from '@shared/types';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

type Tab = 'entry' | 'deleted';

export function HistoryDialog() {
  const { t, i18n } = useTranslation();
  const doc = useApp((s) => s.doc);
  const [tab, setTab] = useState<Tab>(doc ? 'entry' : 'deleted');
  const [versions, setVersions] = useState<EntryVersion[] | null>(null);
  const [deleted, setDeleted] = useState<{ id: string; headword: string; deletedAt: string }[] | null>(null);
  const [pick, setPick] = useState<EntryVersion | null>(null);
  const close = () => useApp.getState().setDialog(null);
  const fmt = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

  useEffect(() => {
    void useApp.getState().flush().then(async () => {
      if (doc) setVersions(await api('history:entry', doc.id));
      setDeleted(await api('history:deleted'));
    });
  }, [doc?.id]);

  /** Write an older version as the current one (recorded on the undo stack). */
  const restore = async (version: EntryDoc) => {
    const before = await api('entries:get', version.id);
    const after = await api('entries:save', version);
    useApp.getState().pushBatch([{ entryId: version.id, before, after }], t('history.restore'));
    await useApp.getState().reloadList();
    await useApp.getState().select(version.id);
    close();
  };

  const restoreDeleted = async (id: string) => {
    const versions = await api('history:entry', id);
    const last = versions.find((v) => v.doc);
    if (last?.doc) await restore(last.doc);
  };

  return (
    <Modal wide title={t('history.title')} onClose={close}
      footer={<>
        {tab === 'entry' && pick?.doc && <button type="button" className="btn primary" onClick={() => void restore(pick.doc!)}>{t('history.restoreThis')}</button>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={close}>{t('common.close')}</button>
      </>}>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'entry'} className={tab === 'entry' ? 'on' : ''} disabled={!doc} onClick={() => setTab('entry')}>
          {t('history.entry', { h: doc?.headword ?? '' })}</button>
        <button type="button" role="tab" aria-selected={tab === 'deleted'} className={tab === 'deleted' ? 'on' : ''} onClick={() => setTab('deleted')}>
          {t('history.deleted', { n: deleted?.length ?? '…' })}</button>
      </div>
      {tab === 'entry' && (
        <div className="history">
          <ul className="versions" role="listbox" aria-label={t('history.title')}>
            {versions?.map((v, i) => (
              <li key={v.id}>
                <button type="button" role="option" aria-selected={pick?.id === v.id} className={pick?.id === v.id ? 'on' : ''} onClick={() => setPick(v)}>
                  <span className="when">{fmt.format(new Date(v.ts))}</span>
                  <span className="what">{i === 0 ? t('history.current') : t(`history.ops.${v.op}`)}{v.author ? ` · ${t(`history.authors.${v.author}`, { defaultValue: v.author })}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="version-view">
            {!pick && <p className="muted">{t('history.pick')}</p>}
            {pick && !pick.doc && <p className="muted">{t('history.ops.delete')}</p>}
            {pick?.doc && (
              <>
                <h3 lang="ar">{pick.doc.headword}{pick.doc.homonymNo ? <sup>{pick.doc.homonymNo}</sup> : null}</h3>
                {pick.doc.root && <p className="muted" lang="ar">{pick.doc.root}</p>}
                <ol className="version-senses">
                  {pick.doc.senses.map((s) => (
                    <li key={s.id}>
                      {s.definition && <p dir="auto">{s.definition}</p>}
                      <p dir="auto">{s.translations.filter((x) => x.text).map((x) => `${x.lang.toUpperCase()}: ${x.text}`).join(' — ')}</p>
                      {s.examples.map((e) => <p key={e.id} className="muted" dir="auto">{Object.values(e.texts).filter(Boolean).join(' — ')}</p>)}
                    </li>
                  ))}
                </ol>
                <p className="muted small">{t(`status.${pick.doc.status}`)}{pick.doc.aiFlag ? ' · ✦' : ''}</p>
              </>
            )}
          </div>
        </div>
      )}
      {tab === 'deleted' && (
        <ul className="deleted-list">
          {deleted && !deleted.length && <li className="muted">{t('history.binEmpty')}</li>}
          {deleted?.map((d) => (
            <li key={d.id}>
              <span lang="ar" className="headword">{d.headword}</span>
              <span className="muted small">{fmt.format(new Date(d.deletedAt))}</span>
              <span className="spacer" />
              <button type="button" className="btn small" onClick={() => void restoreDeleted(d.id)}>{t('history.undelete')}</button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
