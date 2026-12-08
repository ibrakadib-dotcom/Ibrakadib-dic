/** Toolbar: new entry, undo/redo, search (scope + status filter), sort order. */
import { useEffect, useState, forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ENTRY_STATUSES, type SearchQuery } from '@shared/types';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { displayCombo, loadShortcuts } from '../lib/shortcuts';

export const Toolbar = forwardRef<HTMLInputElement>(function Toolbar(_props, searchRef) {
  const { t } = useTranslation();
  const query = useApp((s) => s.query);
  const setQuery = useApp((s) => s.setQuery);
  const info = useApp((s) => s.info);
  const undoN = useApp((s) => s.undoStack.length);
  const redoN = useApp((s) => s.redoStack.length);
  const [text, setText] = useState(query.text);
  const keys = loadShortcuts();

  useEffect(() => setText(query.text), [query.text]);
  useEffect(() => {
    const h = setTimeout(() => { if (text !== useApp.getState().query.text) void setQuery({ text }); }, 180);
    return () => clearTimeout(h);
  }, [text, setQuery]);

  if (!info) return null;

  const changeSort = async (mode: 'alphabetical' | 'root') => {
    const s = useApp.getState();
    await s.flush();
    const next = await api('project:updateSettings', { ...info.settings, sortMode: mode });
    await s.setInfo(next);
  };

  return (
    <div className="toolbar">
      <button type="button" className="btn primary" onClick={() => void useApp.getState().newEntry()} title={displayCombo(keys.newEntry)}>
        ＋ {t('menu.newEntry')}
      </button>
      <button type="button" className="icon-btn" disabled={!undoN} onClick={() => void useApp.getState().undo()} title={`${t('menu.undo')} (${displayCombo(keys.undo)})`}>↶</button>
      <button type="button" className="icon-btn" disabled={!redoN} onClick={() => void useApp.getState().redo()} title={`${t('menu.redo')} (${displayCombo(keys.redo)})`}>↷</button>
      <div className="search">
        <span aria-hidden>🔍</span>
        <input
          ref={searchRef}
          type="search"
          className="input"
          dir="auto"
          value={text}
          placeholder={t('toolbar.search')}
          aria-label={t('menu.find')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') setText(''); }}
        />
        <select className="input" value={query.scope} aria-label="scope" onChange={(e) => void setQuery({ scope: e.target.value as SearchQuery['scope'] })}>
          {(['all', 'headword', 'translation', 'root'] as const).map((s) => <option key={s} value={s}>{t(`toolbar.scope.${s}`)}</option>)}
        </select>
      </div>
      <select className="input" value={query.status} aria-label={t('editor.statusLabel')} onChange={(e) => void setQuery({ status: e.target.value as SearchQuery['status'] })}>
        <option value="all">{t('toolbar.allStatuses')}</option>
        {ENTRY_STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
        <option value="ai">✦ {t('ai.filter')}</option>
      </select>
      <select className="input" value={info.settings.sortMode} aria-label="sort" onChange={(e) => void changeSort(e.target.value as 'alphabetical' | 'root')}>
        <option value="alphabetical">{t('toolbar.sort.alphabetical')}</option>
        <option value="root">{t('toolbar.sort.root')}</option>
      </select>
    </div>
  );
});
