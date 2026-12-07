/** New project: title, author, headword language and one or two target languages. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectLanguage } from '@shared/types';
import { CONTENT_LANGS } from '../../i18n';
import { api } from '../../lib/api';
import { langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function NewProjectDialog() {
  const { t } = useTranslation();
  const close = () => useApp.getState().setDialog(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [source, setSource] = useState('ar');
  const [t1, setT1] = useState('fr');
  const [t2, setT2] = useState('en');
  const [error, setError] = useState('');

  const create = async () => {
    const langs = [source, t1, t2].filter(Boolean);
    if (new Set(langs).size !== langs.length) { setError(t('project.errorSame')); return; }
    const languages: ProjectLanguage[] = langs.map((code, i) => ({ code, role: i === 0 ? 'source' : 'target', position: i }));
    try {
      const info = await api('project:new', {
        title, author, languages,
        ignoreArticle: source === 'ar',
        backwardAccents: source === 'fr',
      });
      if (info) { close(); await useApp.getState().setProject(info); }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const langSelect = (value: string, set: (v: string) => void, optional = false) => (
    <select className="input" value={value} onChange={(e) => set(e.target.value)}>
      {optional && <option value="">{t('project.none')}</option>}
      {CONTENT_LANGS.map((l) => <option key={l} value={l}>{langName(t, l)}</option>)}
    </select>
  );

  return (
    <Modal title={t('project.newTitle')} onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={close}>{t('project.cancel')}</button>
        <button type="button" className="btn primary" onClick={() => void create()}>{t('project.create')}</button>
      </>}>
      <div className="form">
        <label className="field"><span className="field-label">{t('project.title')}</span>
          <input className="input" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        <label className="field"><span className="field-label">{t('project.author')}</span>
          <input className="input" dir="auto" value={author} onChange={(e) => setAuthor(e.target.value)} /></label>
        <label className="field"><span className="field-label">{t('project.source')}</span>{langSelect(source, setSource)}</label>
        <label className="field"><span className="field-label">{t('project.target1')}</span>{langSelect(t1, setT1)}</label>
        <label className="field"><span className="field-label">{t('project.target2')}</span>{langSelect(t2, setT2, true)}</label>
        {error && <p className="err">{error}</p>}
      </div>
    </Modal>
  );
}
