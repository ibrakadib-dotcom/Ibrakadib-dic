/**
 * Root component: layout (list | editor | preview), global shortcuts,
 * menu commands from the native macOS menu, and dialogs.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryStatus } from '@shared/types';
import { useApp } from './stores/app';
import { api } from './lib/api';
import { comboFromEvent, loadShortcuts, NATIVE_IN_TEXT, type ActionId } from './lib/shortcuts';
import { MenuBar } from './components/MenuBar';
import { Toolbar } from './components/Toolbar';
import { EntryList } from './components/EntryList';
import { EntryEditor } from './components/EntryEditor';
import { PagePreview } from './components/PagePreview';
import { installFulfuldeTyping, VirtualKeyboard } from './components/VirtualKeyboard';
import { StatusBar } from './components/StatusBar';
import { Welcome } from './components/Welcome';
import { Splitter } from './components/Splitter';
import { NewProjectDialog } from './components/dialogs/NewProject';
import { SettingsDialog } from './components/dialogs/Settings';
import { QualityDialog } from './components/dialogs/Quality';
import { StatsDialog } from './components/dialogs/Stats';
import { ShortcutsDialog } from './components/dialogs/Shortcuts';
import { Modal } from './components/dialogs/Modal';
import { LayoutDialog } from './components/dialogs/Layout';
import { FrontMatterDialog } from './components/dialogs/FrontMatter';
import { ExportDialog } from './components/dialogs/Export';
import { BookPreview } from './components/book/BookPreview';
import { FontsDialog } from './components/dialogs/Fonts';
import { TemplatesDialog } from './components/dialogs/Templates';
import { CoverDialog } from './components/cover/CoverDialog';
import { ImportDialog } from './components/dialogs/Import';
import { BulkEditDialog } from './components/dialogs/BulkEdit';
import { AiSettingsDialog } from './components/dialogs/AiSettings';
import { AiBatchDialog } from './components/dialogs/AiBatch';
import { HistoryDialog } from './components/dialogs/History';
import { BackupsDialog } from './components/dialogs/Backups';
import { MergeDialog } from './components/dialogs/Merge';

export function App() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info);
  const dialog = useApp((s) => s.dialog);
  const dark = useApp((s) => s.dark);
  const showKeyboard = useApp((s) => s.showKeyboard);
  const showPreview = useApp((s) => s.showPreview);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);

  // Reopen the project that is already open in the main process (e.g. after a reload).
  useEffect(() => { void api('project:current').then((p) => { if (p) void useApp.getState().setProject(p); }); }, []);

  const runAction = useCallback(async (a: ActionId) => {
    const s = useApp.getState();
    const setStatus = (st: EntryStatus) => s.edit((d) => ({ ...d, status: st }));
    switch (a) {
      case 'newProject': s.setDialog('newProject'); break;
      case 'openProject': { const p = await api('project:open'); if (p) await s.setProject(p); break; }
      case 'settings': if (s.info) s.setDialog('settings'); break;
      case 'newEntry': await s.newEntry(); break;
      case 'deleteEntry':
        if (s.doc && window.confirm(t('editor.confirmDelete', { w: s.doc.headword }))) await s.deleteCurrent();
        break;
      case 'undo': await s.undo(); break;
      case 'redo': await s.redo(); break;
      case 'find': searchRef.current?.focus(); searchRef.current?.select(); break;
      case 'nextEntry': await s.selectRelative(1); break;
      case 'prevEntry': await s.selectRelative(-1); break;
      case 'addSense': s.addSense(); break;
      case 'toggleKeyboard': s.toggle('showKeyboard'); break;
      case 'togglePreview': s.toggle('showPreview'); break;
      case 'toggleTheme': s.toggle('dark'); break;
      case 'quality': if (s.info) s.setDialog('quality'); break;
      case 'stats': if (s.info) s.setDialog('stats'); break;
      case 'statusDraft': setStatus('draft'); break;
      case 'statusReview': setStatus('review'); break;
      case 'statusApproved': setStatus('approved'); break;
      case 'layout': if (s.info) s.setDialog('layout'); break;
      case 'frontMatter': if (s.info) s.setDialog('frontMatter'); break;
      case 'bookPreview': if (s.info) s.setDialog('book'); break;
      case 'exportBook': if (s.info) s.setDialog('export'); break;
      case 'fonts': if (s.info) s.setDialog('fonts'); break;
      case 'templates': if (s.info) s.setDialog('templates'); break;
      case 'cover': if (s.info) s.setDialog('cover'); break;
      case 'importData': if (s.info) s.setDialog('import'); break;
      case 'replace': if (s.info) s.setDialog('replace'); break;
      case 'bulkField': if (s.info) s.setDialog('bulkField'); break;
      case 'bulkScript': if (s.info) s.setDialog('bulkScript'); break;
      case 'aiSettings': s.setDialog('aiSettings'); break;
      case 'aiBatch': if (s.info) s.setDialog('aiBatch'); break;
      case 'aiReview': if (s.info) s.setDialog('aiReview'); break;
      case 'history': if (s.info) s.setDialog('history'); break;
      case 'backups': if (s.info) s.setDialog('backups'); break;
      case 'mergeWork': if (s.info) s.setDialog('merge'); break;
      case 'shareExport':
        if (s.info) {
          await s.flush();
          const path = await api('share:export');
          if (path && window.confirm(t('merge.exported', { path }))) void api('app:reveal', path);
        }
        break;
    }
  }, [t]);

  // Fulfulde letters from the physical keyboard («b;» → ɓ).
  useEffect(() => installFulfuldeTyping(), []);

  // Global keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useApp.getState().dialog) return;
      const combo = comboFromEvent(e);
      if (!combo) return;
      const el = e.target as HTMLElement;
      const inText = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (inText && NATIVE_IN_TEXT.has(combo)) return; // let the field undo its own typing
      const map = loadShortcuts();
      const action = (Object.keys(map) as ActionId[]).find((k) => map[k] === combo);
      if (!action) return;
      e.preventDefault();
      void runAction(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runAction]);

  // Commands from the native menu (macOS) and files opened from the OS.
  useEffect(() => window.lex.on((ev) => {
    if (ev.type === 'menu' && ev.command === 'app.prepareClose') {
      void useApp.getState().flush().finally(() => { void api('app:closeReady'); });
    } else if (ev.type === 'menu') {
      const map: Record<string, ActionId> = {
        'project.new': 'newProject', 'project.open': 'openProject', 'entry.new': 'newEntry',
        'book.layout': 'layout', 'book.frontMatter': 'frontMatter', 'book.preview': 'bookPreview', 'book.export': 'exportBook',
        'book.fonts': 'fonts', 'book.templates': 'templates', 'book.cover': 'cover',
        'file.import': 'importData', 'edit.replace': 'replace', 'edit.bulkField': 'bulkField', 'edit.bulkScript': 'bulkScript',
        'file.share': 'shareExport', 'file.merge': 'mergeWork', 'file.backups': 'backups', 'entry.history': 'history',
        'tools.aiBatch': 'aiBatch', 'tools.aiReview': 'aiReview', 'tools.aiSettings': 'aiSettings',
      };
      if (map[ev.command]) void runAction(map[ev.command]);
    } else if (ev.type === 'project-opened') {
      void useApp.getState().setProject(ev.info);
    }
  }), [runAction]);

  return (
    <div className="app">
      <MenuBar runAction={(a) => void runAction(a)} />
      {info ? (
        <>
          <Toolbar ref={searchRef} />
          <div className={`workspace ${showPreview ? 'with-preview' : ''}`}>
            <EntryList />
            <Splitter cssVar="--list-w" min={200} max={520} />
            <div className="editor-col">
              <div className="editor-scroll"><EntryEditor /></div>
              {showKeyboard && <VirtualKeyboard />}
            </div>
            {showPreview && <><Splitter cssVar="--preview-w" min={280} max={760} invert /><PagePreview /></>}
          </div>
          <StatusBar />
        </>
      ) : (
        <Welcome />
      )}

      {dialog === 'newProject' && <NewProjectDialog />}
      {dialog === 'settings' && info && <SettingsDialog />}
      {dialog === 'quality' && info && <QualityDialog />}
      {dialog === 'stats' && info && <StatsDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'layout' && info && <LayoutDialog />}
      {dialog === 'frontMatter' && info && <FrontMatterDialog />}
      {dialog === 'export' && info && <ExportDialog />}
      {dialog === 'book' && info && <BookPreview />}
      {dialog === 'fonts' && info && <FontsDialog />}
      {dialog === 'templates' && info && <TemplatesDialog />}
      {dialog === 'cover' && info && <CoverDialog />}
      {dialog === 'import' && info && <ImportDialog />}
      {dialog === 'replace' && info && <BulkEditDialog initialTab="replace" />}
      {dialog === 'bulkField' && info && <BulkEditDialog initialTab="field" />}
      {dialog === 'bulkScript' && info && <BulkEditDialog initialTab="script" />}
      {dialog === 'aiSettings' && <AiSettingsDialog />}
      {dialog === 'aiBatch' && info && <AiBatchDialog />}
      {dialog === 'aiReview' && info && <AiBatchDialog initialTab="review" />}
      {dialog === 'history' && info && <HistoryDialog />}
      {dialog === 'backups' && info && <BackupsDialog />}
      {dialog === 'merge' && info && <MergeDialog />}
      {dialog === 'about' && (
        <Modal title={t('menu.about')} onClose={() => useApp.getState().setDialog(null)}>
          <p><strong>{t('app.name')}</strong> — Lexicon Studio 1.2.0</p>
          <p>{t('app.tagline')}</p>
          <p className="muted">Fonts: Amiri, Scheherazade New, Noto Naskh Arabic, Noto Sans Arabic, Noto Serif — SIL Open Font License.</p>
        </Modal>
      )}
    </div>
  );
}
