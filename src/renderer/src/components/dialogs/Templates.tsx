/**
 * Interior templates: built-in designs and the user's own saved layouts,
 * each shown as a real first page of the dictionary.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlanInput } from '@shared/layout/plan';
import type { LayoutSettings } from '@shared/layout/settings';
import { INTERIOR_TEMPLATES, applyLayoutPatch, applyUserLayout, layoutToPatch } from '@shared/templates/interior';
import { sampleEntries } from '@shared/templates/sample';
import { targetLanguages, type EntryDoc, type UserTemplate } from '@shared/types';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { PagedBook } from '../book/PagedBook';
import { Modal } from './Modal';
import { SaveAsButton } from '../SaveAsButton';

interface Card { id: string; name: string; desc?: string; layout: LayoutSettings; user?: UserTemplate }

export function TemplatesDialog() {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = () => useApp.getState().setDialog(null);
  const [keepPage, setKeepPage] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [user, setUser] = useState<UserTemplate[]>([]);
  const [sample, setSample] = useState<EntryDoc[] | null>(null);
  const lang = i18n.language as 'ar' | 'fr' | 'en';

  useEffect(() => { void api('templates:list', 'interior').then(setUser); }, []);
  useEffect(() => {
    const list = useApp.getState().entries;
    if (list.length < 8) { setSample(sampleEntries(targetLanguages(info.settings))); return; }
    void api('entries:getMany', list.slice(0, 40).map((e) => e.id)).then(setSample);
  }, [info.settings]);

  const cards: Card[] = useMemo(() => [
    ...INTERIOR_TEMPLATES.map((tp) => ({ id: tp.id, name: tp.name[lang], desc: tp.desc[lang], layout: applyLayoutPatch(info.layout, tp.patch, keepPage) })),
    ...user.map((u) => ({ id: u.id, name: u.name, layout: applyUserLayout(info.layout, u.data, keepPage), user: u })),
  ], [info.layout, user, keepPage, lang]);

  const apply = async (layout: LayoutSettings) => {
    await useApp.getState().setInfo(await api('project:saveLayout', layout));
    close();
  };

  const saveCurrent = async (name: string) => {
    await api('templates:save', { kind: 'interior', name, data: layoutToPatch(info.layout) });
    setUser(await api('templates:list', 'interior'));
  };

  const importFiles = async () => {
    const r = await api('templates:import', 'interior');
    setUser(await api('templates:list', 'interior'));
    setNote(r.errors.length ? { ok: false, text: `${t('templates.importErrors')} ${r.errors.join(' · ')}` } : r.added.length ? { ok: true, text: t('templates.imported', { n: r.added.length }) } : null);
  };

  return (
    <Modal wide title={t('templates.title')} onClose={close}
      footer={<>
        <label className="check"><input type="checkbox" checked={keepPage} onChange={(e) => setKeepPage(e.target.checked)} /> {t('templates.keepPage')}</label>
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => void importFiles()}>{t('templates.importFile')}</button>
        <SaveAsButton label={t('templates.saveCurrent')} onSave={saveCurrent} />
        <button type="button" className="btn primary" onClick={close}>{t('common.close')}</button>
      </>}>
      <p className="hint">{t('templates.hint')}</p>
      {note && <p className={note.ok ? 'ok' : 'err'}>{note.text}</p>}
      <div className="tpl-grid">
        {cards.map((c) => (
          <TemplateCard key={c.id} card={c} sample={sample} info={info}
            onApply={() => void apply(c.layout)}
            onDelete={c.user ? () => void api('templates:delete', c.user!.id).then(() => api('templates:list', 'interior')).then(setUser) : undefined}
            onExport={c.user ? () => void api('templates:export', c.user!.id).then((p) => p && setNote({ ok: true, text: t('templates.exported', { path: p }) })) : undefined} />
        ))}
      </div>
    </Modal>
  );
}

function TemplateCard({ card, sample, info, onApply, onDelete, onExport }: {
  card: Card; sample: EntryDoc[] | null; info: NonNullable<ReturnType<typeof useApp.getState>['info']>;
  onApply: () => void; onDelete?: () => void; onExport?: () => void;
}) {
  const { t } = useTranslation();
  const input = useMemo((): PlanInput | null => sample && ({
    settings: info.settings, fields: info.fields, frontMatter: info.frontMatter, entries: sample, media: [],
    layout: { ...card.layout, bodyOnRecto: false, chapterMode: 'inline' }, includeFrontMatter: false, includeIndexes: false,
  }), [sample, info, card.layout]);
  const current = JSON.stringify(layoutToPatch(info.layout)) === JSON.stringify(layoutToPatch(card.layout));
  return (
    <div className={`tpl-card ${current ? 'on' : ''}`} data-template={card.id}>
      <div className="tpl-thumb"><PagedBook input={input} scale="fit" maxPages={1} debounce={50} /></div>
      <div className="tpl-meta">
        <strong>{card.name}</strong>
        {card.desc && <span className="muted small">{card.desc}</span>}
        <span className="muted small">{card.layout.page.preset} · {t('templates.cols', { n: card.layout.columns })} · {card.layout.fonts.arabic}</span>
      </div>
      <div className="tpl-actions">
        <button type="button" className="btn small primary" onClick={onApply}>{current ? '✓' : t('templates.apply')}</button>
        {onExport && <button type="button" className="icon-btn" title={t('templates.exportFile')} aria-label={t('templates.exportFile')} onClick={onExport}>⤓</button>}
        {onDelete && <button type="button" className="icon-btn" title={t('common.delete')} onClick={onDelete}>✕</button>}
      </div>
    </div>
  );
}
