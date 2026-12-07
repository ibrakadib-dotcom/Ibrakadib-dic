/** Quality report: duplicates, broken references, missing translations… Click to jump. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { QualityIssue } from '@shared/types';
import { api } from '../../lib/api';
import { langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function QualityDialog() {
  const { t } = useTranslation();
  const [issues, setIssues] = useState<QualityIssue[] | null>(null);
  const close = () => useApp.getState().setDialog(null);
  const load = async () => { await useApp.getState().flush(); setIssues(await api('project:quality')); };
  useEffect(() => { void load(); }, []);

  const groups = new Map<string, QualityIssue[]>();
  for (const i of issues ?? []) groups.set(i.kind, [...(groups.get(i.kind) ?? []), i]);

  return (
    <Modal wide title={t('quality.title')} onClose={close}
      footer={<button type="button" className="btn" onClick={() => void load()}>{t('quality.refresh')}</button>}>
      {issues === null ? <p>…</p> : issues.length === 0 ? <p className="ok-msg">{t('quality.none')}</p> : (
        <>
          <p>{t('quality.count', { n: issues.length })}</p>
          {[...groups].map(([kind, list]) => (
            <section key={kind} className="issue-group">
              <h3>{t(`quality.kinds.${kind}`)} <small>({list.length})</small></h3>
              <ul>
                {list.map((i, k) => (
                  <li key={k}>
                    <button type="button" className="link" onClick={() => { void useApp.getState().select(i.entryId); close(); }}>
                      <span dir="auto">{i.headword}</span>
                    </button>
                    {i.detail && <span className="muted" dir="auto"> — {i.kind === 'missing-translation' ? langName(t, i.detail) : i.detail}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Modal>
  );
}
