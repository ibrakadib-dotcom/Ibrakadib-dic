/**
 * Front and back matter of the book: title and copyright pages, introduction,
 * user guide, list of symbols, table of contents and reverse indexes.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { targetLanguages } from '@shared/types';
import { isValidIsbn, type FrontMatter } from '@shared/layout/settings';
import { api } from '../../lib/api';
import { langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

type Tab = 'pages' | 'title' | 'texts' | 'indexes';
type TextKey = 'title' | 'subtitle' | 'authors' | 'publisher' | 'place' | 'year' | 'edition' | 'isbn' | 'copyright';

export function FrontMatterDialog() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = () => useApp.getState().setDialog(null);
  const [tab, setTab] = useState<Tab>('pages');
  const [fm, setFm] = useState<FrontMatter>(info.frontMatter);
  const set = <K extends keyof FrontMatter>(k: K, v: FrontMatter[K]) => setFm((p) => ({ ...p, [k]: v }));
  const isbnBad = fm.isbn.trim() !== '' && !isValidIsbn(fm.isbn);

  const save = async () => {
    const next = await api('project:saveFrontMatter', fm);
    await useApp.getState().setInfo(next);
    close();
  };

  const toggle = (k: 'titlePage' | 'copyrightPage' | 'introduction' | 'guide' | 'symbols' | 'toc') => (
    <label className="check" key={k}><input type="checkbox" checked={fm[k]} onChange={(e) => set(k, e.target.checked)} /> {t(`front.${k}`)}</label>
  );
  const text = (k: TextKey, multiline = false) => (
    <label className="field" key={k}><span className="field-label">{t(`front.${k}`)}</span>
      {multiline
        ? <textarea className="input" dir="auto" rows={3} value={fm[k]} onChange={(e) => set(k, e.target.value)} />
        : <input className="input" dir="auto" value={fm[k]} placeholder={k === 'title' ? info.settings.title : undefined} onChange={(e) => set(k, e.target.value)} />}
    </label>
  );

  return (
    <Modal wide title={t('front.title_')} onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" onClick={() => void save()}>{t('settings.save')}</button>
      </>}>
      <div className="tabs" role="tablist">
        {(['pages', 'title', 'texts', 'indexes'] as Tab[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t(`front.tabs.${k}`)}
          </button>
        ))}
      </div>

      {tab === 'pages' && (
        <div className="form">
          <p className="hint">{t('front.pagesHint')}</p>
          {(['titlePage', 'copyrightPage', 'toc', 'introduction', 'guide', 'symbols'] as const).map(toggle)}
        </div>
      )}

      {tab === 'title' && (
        <div className="form">
          <div className="grid2">
            {text('title')}{text('subtitle')}{text('authors')}{text('publisher')}{text('place')}{text('year')}{text('edition')}
            <label className="field"><span className="field-label">{t('front.isbn')}</span>
              <input className={`input ${isbnBad ? 'invalid' : ''}`} dir="ltr" value={fm.isbn} onChange={(e) => set('isbn', e.target.value)} placeholder="978-…" />
              {isbnBad && <span className="err small">{t('front.isbnInvalid')}</span>}
            </label>
          </div>
          {text('copyright', true)}
        </div>
      )}

      {tab === 'texts' && (
        <div className="form">
          <label className="field"><span className="field-label">{t('front.introductionText')}</span>
            <textarea className="input" dir="auto" rows={9} value={fm.introductionText} onChange={(e) => set('introductionText', e.target.value)} /></label>
          <label className="field"><span className="field-label">{t('front.guideText')}</span>
            <textarea className="input" dir="auto" rows={9} value={fm.guideText} onChange={(e) => set('guideText', e.target.value)} /></label>
          <p className="hint">{t('front.textsHint')}</p>
        </div>
      )}

      {tab === 'indexes' && (
        <div className="form">
          <p className="hint">{t('front.indexesHint')}</p>
          {targetLanguages(info.settings).map((lang) => (
            <label className="check" key={lang}>
              <input type="checkbox" checked={fm.reverseIndexes.includes(lang)}
                onChange={(e) => set('reverseIndexes', e.target.checked ? [...fm.reverseIndexes, lang] : fm.reverseIndexes.filter((x) => x !== lang))} />
              {t('front.indexFor', { lang: langName(t, lang) })}
            </label>
          ))}
          <label className="field"><span className="field-label">{t('front.indexColumns')}</span>
            <div className="seg">
              {([1, 2, 3] as const).map((n) => (
                <button key={n} type="button" className={fm.reverseIndexColumns === n ? 'on' : ''} onClick={() => set('reverseIndexColumns', n)}>{n}</button>
              ))}
            </div>
          </label>
        </div>
      )}
    </Modal>
  );
}
