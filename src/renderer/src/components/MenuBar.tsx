/**
 * In-window menu bar, drawn by the UI so it follows the interface language
 * and direction. Commands are dispatched through `runAction`.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../stores/app';
import { applyUiLang, UI_LANGS, type UiLang } from '../i18n';
import { displayCombo, loadShortcuts, type ActionId } from '../lib/shortcuts';

interface Item { label: string; action?: ActionId | (() => void); checked?: boolean; disabled?: boolean; sep?: boolean }

export function MenuBar({ runAction }: { runAction: (a: ActionId) => void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const hasProject = useApp((s) => Boolean(s.info));
  const hasDoc = useApp((s) => Boolean(s.doc));
  const dark = useApp((s) => s.dark);
  const kb = useApp((s) => s.showKeyboard);
  const pv = useApp((s) => s.showPreview);
  const keys = loadShortcuts();

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  const menus: { label: string; items: Item[] }[] = [
    { label: t('menu.file'), items: [
      { label: t('menu.newProject'), action: 'newProject' },
      { label: t('menu.openProject'), action: 'openProject' },
      { label: t('menu.closeProject'), action: () => void useApp.getState().setProject(null), disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.projectSettings'), action: 'settings', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.import'), action: 'importData', disabled: !hasProject },
      { label: t('menu.export'), action: 'exportBook', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.shareExport'), action: 'shareExport', disabled: !hasProject },
      { label: t('menu.mergeWork'), action: 'mergeWork', disabled: !hasProject },
      { label: t('menu.backups'), action: 'backups', disabled: !hasProject },
    ] },
    { label: t('menu.edit'), items: [
      { label: t('menu.undo'), action: 'undo', disabled: !hasProject },
      { label: t('menu.redo'), action: 'redo', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.find'), action: 'find', disabled: !hasProject },
      { label: t('menu.replace'), action: 'replace', disabled: !hasProject },
      { label: t('menu.bulkField'), action: 'bulkField', disabled: !hasProject },
      { label: t('menu.bulkScript'), action: 'bulkScript', disabled: !hasProject },
    ] },
    { label: t('menu.entry'), items: [
      { label: t('menu.newEntry'), action: 'newEntry', disabled: !hasProject },
      { label: t('menu.addSense'), action: 'addSense', disabled: !hasDoc },
      { label: t('menu.deleteEntry'), action: 'deleteEntry', disabled: !hasDoc },
      { label: t('menu.history'), action: 'history', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.nextEntry'), action: 'nextEntry', disabled: !hasProject },
      { label: t('menu.prevEntry'), action: 'prevEntry', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('status.draft'), action: 'statusDraft', disabled: !hasDoc },
      { label: t('status.review'), action: 'statusReview', disabled: !hasDoc },
      { label: t('status.approved'), action: 'statusApproved', disabled: !hasDoc },
    ] },
    { label: t('menu.view'), items: [
      { label: t('menu.preview'), action: 'togglePreview', checked: pv },
      { label: t('menu.keyboard'), action: 'toggleKeyboard', checked: kb },
      { label: t('menu.theme'), action: 'toggleTheme', checked: dark },
      { sep: true, label: '' },
      ...UI_LANGS.map((l): Item => ({
        label: { ar: 'العربية', fr: 'Français', en: 'English' }[l],
        checked: i18n.language === l,
        action: () => applyUiLang(l as UiLang),
      })),
    ] },
    { label: t('menu.book'), items: [
      { label: t('menu.layout'), action: 'layout', disabled: !hasProject },
      { label: t('menu.frontMatter'), action: 'frontMatter', disabled: !hasProject },
      { label: t('menu.templates'), action: 'templates', disabled: !hasProject },
      { label: t('menu.fonts'), action: 'fonts', disabled: !hasProject },
      { label: t('menu.cover'), action: 'cover', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.bookPreview'), action: 'bookPreview', disabled: !hasProject },
      { label: t('menu.export'), action: 'exportBook', disabled: !hasProject },
    ] },
    { label: t('menu.tools'), items: [
      { label: t('menu.quality'), action: 'quality', disabled: !hasProject },
      { label: t('menu.stats'), action: 'stats', disabled: !hasProject },
      { sep: true, label: '' },
      { label: t('menu.aiBatch'), action: 'aiBatch', disabled: !hasProject },
      { label: t('menu.aiReview'), action: 'aiReview', disabled: !hasProject },
      { label: t('menu.aiSettings'), action: 'aiSettings' },
      { sep: true, label: '' },
      { label: t('menu.shortcuts'), action: () => useApp.getState().setDialog('shortcuts') },
    ] },
    { label: t('menu.help'), items: [
      { label: t('menu.about'), action: () => useApp.getState().setDialog('about') },
    ] },
  ];

  const run = (it: Item) => {
    setOpen(null);
    if (typeof it.action === 'function') it.action();
    else if (it.action) runAction(it.action);
  };

  return (
    <nav className="menubar" ref={ref}>
      {menus.map((m, i) => (
        <div className="menu" key={m.label}>
          <button type="button" className={`menu-title ${open === i ? 'open' : ''}`}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => { if (open !== null) setOpen(i); }}>
            {m.label}
          </button>
          {open === i && (
            <div className="menu-pop" role="menu">
              {m.items.map((it, k) => it.sep ? <hr key={k} /> : (
                <button key={k} type="button" role="menuitem" disabled={it.disabled} className="menu-item" onClick={() => run(it)}>
                  <span className="check">{it.checked ? '✓' : ''}</span>
                  <span className="label">{it.label}</span>
                  <span className="kbd">{typeof it.action === 'string' ? displayCombo(keys[it.action]) : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      <span className="menubar-spacer" />
      <div className="lang-switch" role="group" aria-label={t('menu.language')}>
        {UI_LANGS.map((l) => (
          <button key={l} type="button" className={i18n.language === l ? 'on' : ''} onClick={() => applyUiLang(l)}>
            {{ ar: 'ع', fr: 'Fr', en: 'En' }[l]}
          </button>
        ))}
      </div>
      <button type="button" className="icon-btn" title={t('menu.theme')} onClick={() => runAction('toggleTheme')}>{dark ? '☀' : '☾'}</button>
    </nav>
  );
}
