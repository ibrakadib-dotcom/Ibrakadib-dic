/** Statistics: totals, status breakdown, progress and entries per chapter letter. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ENTRY_STATUSES, type ProjectStats } from '@shared/types';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function StatsDialog() {
  const { t, i18n } = useTranslation();
  const [s, setS] = useState<ProjectStats | null>(null);
  useEffect(() => { void useApp.getState().flush().then(() => api('project:stats')).then(setS); }, []);
  const nf = new Intl.NumberFormat(i18n.language === 'ar' ? 'ar-u-nu-arab' : i18n.language);
  const pct = s && s.total ? Math.round((s.byStatus.approved / s.total) * 100) : 0;
  const max = Math.max(1, ...(s?.byChapter.map((c) => c.count) ?? [1]));

  return (
    <Modal wide title={t('stats.title')} onClose={() => useApp.getState().setDialog(null)}>
      {!s ? <p>…</p> : (
        <div className="stats">
          <div className="tiles">
            <div className="tile"><span>{t('stats.total')}</span><strong>{nf.format(s.total)}</strong></div>
            <div className="tile"><span>{t('stats.progress')}</span><strong>{nf.format(pct)}%</strong></div>
            {ENTRY_STATUSES.map((st) => (
              <div className={`tile st-${st}`} key={st}><span>{t(`status.${st}`)}</span><strong>{nf.format(s.byStatus[st])}</strong></div>
            ))}
          </div>
          <div className="stack-bar" aria-label={t('stats.byStatus')}>
            {ENTRY_STATUSES.map((st) => s.total ? <span key={st} className={`st-${st}`} style={{ flexGrow: s.byStatus[st] }} title={`${t(`status.${st}`)}: ${s.byStatus[st]}`} /> : null)}
          </div>
          <h3>{t('stats.byChapter')}</h3>
          <div className="chapter-bars">
            {s.byChapter.map((c) => (
              <div className="cbar" key={c.chapter} title={`${c.chapter}: ${c.count}`}>
                <span className="v">{nf.format(c.count)}</span>
                <span className="b" style={{ height: `${(c.count / max) * 100}%` }} />
                <span className="l" lang="ar">{c.chapter}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
