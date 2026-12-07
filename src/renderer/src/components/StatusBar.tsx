/** Bottom status bar: autosave state, counts, progress. */
import { useTranslation } from 'react-i18next';
import { useApp } from '../stores/app';

export function StatusBar() {
  const { t, i18n } = useTranslation();
  const s = useApp();
  if (!s.info) return null;
  const total = s.entries.length;
  const approved = s.entries.filter((e) => e.status === 'approved').length;
  const pct = total ? Math.round((approved / total) * 100) : 0;
  const nf = new Intl.NumberFormat(i18n.language === 'ar' ? 'ar-u-nu-arab' : i18n.language);

  let save = '';
  if (s.saveState === 'saving') save = t('statusbar.saving');
  else if (s.saveState === 'error') save = t('statusbar.error', { e: s.saveError });
  else if (s.savedAt) save = t('statusbar.saved', { t: s.savedAt.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) });

  return (
    <footer className="statusbar">
      <span className={s.saveState === 'error' ? 'err' : ''}>{save}</span>
      <span>
        {s.visibleIds ? t('statusbar.shown', { n: nf.format(s.visibleIds.length), t: nf.format(total) }) : t('statusbar.entries', { n: nf.format(total) })}
      </span>
      <span className="progress" title={t('stats.progress')}>
        <span className="bar"><span style={{ width: `${pct}%` }} /></span> {nf.format(pct)}{i18n.language === 'ar' ? '٪' : '%'}
      </span>
      <span className="path" title={s.info.path}>{s.info.path.split(/[\\/]/).pop()}</span>
    </footer>
  );
}
