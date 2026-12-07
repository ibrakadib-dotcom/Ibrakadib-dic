/** Start screen: new project, open project, recent projects. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecentProject } from '@shared/api';
import { api } from '../lib/api';
import { useApp } from '../stores/app';

export function Welcome() {
  const { t, i18n } = useTranslation();
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { void api('project:recent').then(setRecent); }, []);

  const open = async (path?: string) => {
    try {
      setError('');
      const info = await api('project:open', path);
      if (info) await useApp.getState().setProject(info);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="welcome">
      <div className="welcome-card">
        <div className="logo" aria-hidden>ق</div>
        <h1>{t('welcome.title')}</h1>
        <p className="tagline">{t('app.tagline')}</p>
        <div className="welcome-actions">
          <button type="button" className="btn primary big" onClick={() => useApp.getState().setDialog('newProject')}>＋ {t('welcome.new')}</button>
          <button type="button" className="btn big" onClick={() => void open()}>📂 {t('welcome.open')}</button>
        </div>
        {error && <p className="err">{error}</p>}
        <h2>{t('welcome.recent')}</h2>
        {recent.length === 0 ? <p className="muted">{t('welcome.none')}</p> : (
          <ul className="recent">
            {recent.map((r) => (
              <li key={r.path}>
                <button type="button" onClick={() => void open(r.path)}>
                  <strong dir="auto">{r.title}</strong>
                  <small dir="ltr">{r.path}</small>
                  <small>{new Date(r.openedAt).toLocaleDateString(i18n.language)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
