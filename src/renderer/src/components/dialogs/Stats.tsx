/**
 * Statistics: totals and progress, entries per letter (by status), translation
 * coverage per language, senses per domain, AI work waiting for review, and
 * editing activity over the last 30 days.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ENTRY_STATUSES, type ProjectStats } from '@shared/types';
import { api } from '../../lib/api';
import { langName, optionLabel } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function StatsDialog() {
  const { t, i18n } = useTranslation();
  const [s, setS] = useState<ProjectStats | null>(null);
  useEffect(() => { void useApp.getState().flush().then(() => api('project:stats')).then(setS); }, []);
  const nf = new Intl.NumberFormat(i18n.language === 'ar' ? 'ar-u-nu-arab' : i18n.language);
  const pctOf = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
  const pct = s ? pctOf(s.byStatus.approved, s.total) : 0;
  const max = Math.max(1, ...(s?.byChapter.map((c) => c.count) ?? [1]));
  const maxDomain = Math.max(1, ...(s?.byDomain.map((d) => d.count) ?? [1]));
  const days = (() => {
    if (!s) return [];
    const map = new Map(s.activity.map((a) => [a.day, a.count]));
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10);
      return { day: d, count: map.get(d) ?? 0 };
    });
  })();
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const go = (fn: () => void) => { useApp.getState().setDialog(null); fn(); };

  return (
    <Modal wide title={t('stats.title')} onClose={() => useApp.getState().setDialog(null)}>
      {!s ? <p>…</p> : (
        <div className="stats">
          <div className="tiles">
            <div className="tile"><span>{t('stats.total')}</span><strong>{nf.format(s.total)}</strong></div>
            <div className="tile"><span>{t('stats.senses')}</span><strong>{nf.format(s.senses)}</strong></div>
            <div className="tile"><span>{t('stats.progress')}</span><strong>{nf.format(pct)}%</strong></div>
            {ENTRY_STATUSES.map((st) => (
              <div className={`tile st-${st}`} key={st}><span>{t(`status.${st}`)}</span><strong>{nf.format(s.byStatus[st])}</strong></div>
            ))}
            <button type="button" className="tile ai" disabled={!s.aiFlagged} onClick={() => go(() => void useApp.getState().setQuery({ status: 'ai' }))}>
              <span>✦ {t('stats.aiFlagged')}</span><strong>{nf.format(s.aiFlagged)}</strong></button>
            <button type="button" className="tile ai" disabled={!s.aiPending} onClick={() => go(() => useApp.getState().setDialog('aiReview'))}>
              <span>✦ {t('stats.aiPending')}</span><strong>{nf.format(s.aiPending)}</strong></button>
          </div>
          <div className="stack-bar" aria-label={t('stats.byStatus')}>
            {ENTRY_STATUSES.map((st) => s.total ? <span key={st} className={`st-${st}`} style={{ flexGrow: s.byStatus[st] }} title={`${t(`status.${st}`)}: ${s.byStatus[st]}`} /> : null)}
          </div>

          <div className="stats-cols">
            <section>
              <h3>{t('stats.translated')}</h3>
              {Object.entries(s.translated).map(([lang, n]) => (
                <div className="hbar" key={lang}>
                  <span className="l">{langName(t, lang)}</span>
                  <span className="track"><span className="fill" style={{ width: `${pctOf(n, s.senses)}%` }} /></span>
                  <span className="v">{nf.format(pctOf(n, s.senses))}%</span>
                </div>
              ))}
            </section>
            <section>
              <h3>{t('stats.byDomain')}</h3>
              {s.byDomain.length === 0 && <p className="muted">—</p>}
              {s.byDomain.slice(0, 12).map((d) => (
                <div className="hbar" key={d.domain}>
                  <span className="l">{d.domain ? optionLabel(t, 'domain', d.domain) : t('stats.noDomain')}</span>
                  <span className="track"><span className={`fill ${d.domain ? '' : 'none'}`} style={{ width: `${(d.count / maxDomain) * 100}%` }} /></span>
                  <span className="v">{nf.format(d.count)}</span>
                </div>
              ))}
            </section>
          </div>

          <h3>{t('stats.byChapter')}</h3>
          <div className="chapter-bars">
            {s.byChapter.map((c) => (
              <div className="cbar" key={c.chapter} title={`${c.chapter}: ${c.count} — ${ENTRY_STATUSES.map((st) => `${t(`status.${st}`)} ${c.byStatus[st]}`).join(' · ')}`}>
                <span className="v">{nf.format(c.count)}</span>
                <span className="b stacked" style={{ height: `${(c.count / max) * 100}%` }}>
                  {ENTRY_STATUSES.map((st) => <span key={st} className={`st-${st}`} style={{ flexGrow: c.byStatus[st] }} />)}
                </span>
                <span className="l" lang="ar">{c.chapter}</span>
              </div>
            ))}
          </div>

          <h3>{t('stats.activity')}</h3>
          <div className="activity" aria-label={t('stats.activity')}>
            {days.map((d) => <span key={d.day} title={`${d.day}: ${d.count}`} style={{ height: `${Math.max(2, (d.count / maxDay) * 100)}%` }} className={d.count ? 'on' : ''} />)}
          </div>
        </div>
      )}
    </Modal>
  );
}
