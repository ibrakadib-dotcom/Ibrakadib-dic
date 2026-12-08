/** Shortcut editor: click "Change", press a new combination; conflicts are flagged. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { comboFromEvent, DEFAULT_SHORTCUTS, displayCombo, loadShortcuts, saveShortcuts, type ActionId } from '../../lib/shortcuts';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export const ACTION_LABEL: Record<ActionId, string> = {
  newEntry: 'menu.newEntry', deleteEntry: 'menu.deleteEntry', undo: 'menu.undo', redo: 'menu.redo', find: 'menu.find',
  nextEntry: 'menu.nextEntry', prevEntry: 'menu.prevEntry', addSense: 'menu.addSense', toggleKeyboard: 'menu.keyboard',
  togglePreview: 'menu.preview', toggleTheme: 'menu.theme', quality: 'menu.quality', stats: 'menu.stats',
  settings: 'menu.projectSettings', newProject: 'menu.newProject', openProject: 'menu.openProject',
  statusDraft: 'status.draft', statusReview: 'status.review', statusApproved: 'status.approved',
  layout: 'menu.layout', frontMatter: 'menu.frontMatter', bookPreview: 'menu.bookPreview', exportBook: 'menu.export',
  fonts: 'menu.fonts', templates: 'menu.templates', cover: 'menu.cover',
  importData: 'menu.import', replace: 'menu.replace', bulkField: 'menu.bulkField', bulkScript: 'menu.bulkScript',
  aiBatch: 'menu.aiBatch', aiReview: 'menu.aiReview', aiSettings: 'menu.aiSettings', history: 'menu.history',
  backups: 'menu.backups', shareExport: 'menu.shareExport', mergeWork: 'menu.mergeWork',
};

export function ShortcutsDialog() {
  const { t } = useTranslation();
  const [map, setMap] = useState(loadShortcuts());
  const [recording, setRecording] = useState<ActionId | null>(null);

  useEffect(() => {
    if (!recording) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setRecording(null); return; }
      const c = comboFromEvent(e);
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      const next = { ...map, [recording]: c };
      setMap(next);
      saveShortcuts(next);
      setRecording(null);
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [recording, map]);

  const conflicts = (a: ActionId) =>
    (Object.keys(map) as ActionId[]).filter((b) => b !== a && map[b] && map[b] === map[a]).map((b) => t(ACTION_LABEL[b]));

  return (
    <Modal title={t('shortcuts.title')} onClose={() => useApp.getState().setDialog(null)}
      footer={<button type="button" className="btn" onClick={() => { setMap({ ...DEFAULT_SHORTCUTS }); saveShortcuts(DEFAULT_SHORTCUTS); }}>{t('shortcuts.reset')}</button>}>
      <table className="shortcuts">
        <tbody>
          {(Object.keys(ACTION_LABEL) as ActionId[]).map((a) => {
            const c = conflicts(a);
            return (
              <tr key={a}>
                <td>{t(ACTION_LABEL[a])}</td>
                <td><kbd dir="ltr">{recording === a ? t('shortcuts.press') : displayCombo(map[a])}</kbd>
                  {c.length > 0 && <small className="warn"> {t('shortcuts.conflict', { a: c.join('، ') })}</small>}</td>
                <td><button type="button" className="btn small" onClick={() => setRecording(a)}>{t('shortcuts.change')}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Modal>
  );
}
