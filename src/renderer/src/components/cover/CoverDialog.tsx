/**
 * Cover designer: template gallery, texts, colours and fonts, picture,
 * spine (page count × paper thickness), barcode, bleed and crop marks,
 * with a live preview of the full wrap and PDF export.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { availableFamilies } from '@shared/fonts/registry';
import { coverTextFor, estimatePages, spineWidth, type CoverSettings } from '@shared/layout/cover';
import { isbnToEan13 } from '@shared/layout/barcode';
import { COVER_TEMPLATES, applyCoverTemplate } from '@shared/templates/cover';
import { sourceLanguage, type UserTemplate } from '@shared/types';
import { isRtlLanguage } from '@shared/lang/sortKey';
import type { ExportResult } from '@shared/layout/job';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from '../dialogs/Modal';
import { CoverView } from './CoverView';
import { SaveAsButton } from '../SaveAsButton';

type Tab = 'design' | 'text' | 'image' | 'print';

export function CoverDialog() {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info)!;
  const entryCount = useApp((s) => s.entries.length);
  const bookPages = useApp((s) => s.bookPages);
  const close = () => { if (!busy) useApp.getState().setDialog(null); };
  const [c, setC] = useState<CoverSettings>(info.cover);
  const [tab, setTab] = useState<Tab>('design');
  const [userTpl, setUserTpl] = useState<UserTemplate[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; path?: string } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [pw, setPw] = useState(600);
  const set = <K extends keyof CoverSettings>(k: K, v: CoverSettings[K]) => setC((p) => ({ ...p, [k]: v }));

  useEffect(() => { void api('templates:list', 'cover').then(setUserTpl); }, []);
  useEffect(() => {
    const el = previewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setPw(Math.max(200, el.clientWidth - 24)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const src = sourceLanguage(info.settings);
  const text = useMemo(() => coverTextFor(c, info.frontMatter, info.settings, src, isRtlLanguage(src) ? 'rtl' : 'ltr'), [c, info, src]);
  const pages = c.pageCount ?? bookPages ?? estimatePages(entryCount, info.layout.columns, info.layout.fontSize);
  const pagesKnown = c.pageCount !== null || bookPages !== null;
  const families = availableFamilies(info.fonts);
  const ean = isbnToEan13(info.frontMatter.isbn);
  const lang = i18n.language as 'ar' | 'fr' | 'en';

  const save = async () => {
    const next = await api('project:saveCover', c);
    await useApp.getState().setInfo(next);
  };

  const exportPdf = async () => {
    setBusy(true); setMsg(null);
    try {
      await save();
      const r: ExportResult | null = await api('export:run', {
        format: 'cover', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true, cropMarks: c.cropMarks, bleed: c.bleed,
      });
      if (r?.cover) {
        if (c.pageCount === null) useApp.setState({ bookPages: r.cover.pages });
        setMsg({ ok: true, text: t('cover.exported', { pages: r.cover.pages, spine: r.cover.spine }), path: r.path });
      }
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    } finally { setBusy(false); }
  };

  const saveAsTemplate = async (name: string) => {
    const { template: _t, title: _a, subtitle: _b, authors: _c, publisher: _d, backText: _e, imageId: _f, pageCount: _g, ...look } = c;
    await api('templates:save', { kind: 'cover', name, data: look });
    setUserTpl(await api('templates:list', 'cover'));
  };

  const famSelect = (value: string, onChange: (v: string) => void) => (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {families.map((f) => <option key={f.family} value={f.family} style={{ fontFamily: `'${f.family}'` }}>{f.family}{f.bundled ? '' : ' ★'}</option>)}
    </select>
  );
  const textField = (k: 'title' | 'subtitle' | 'authors' | 'publisher', fallback: string) => (
    <label className="field" key={k}><span className="field-label">{t(`front.${k}`)}</span>
      <input className="input" dir="auto" value={c[k]} placeholder={fallback} onChange={(e) => set(k, e.target.value)} /></label>
  );

  return (
    <Modal wide title={t('cover.title')} onClose={close}
      footer={<>
        {msg && <span className={msg.ok ? 'ok' : 'err'}>{msg.text}
          {msg.path && <button type="button" className="btn small" onClick={() => void api('app:reveal', msg.path!)}>{t('export.reveal')}</button>}</span>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={() => void api('templates:import', 'cover').then(async (r) => {
          setUserTpl(await api('templates:list', 'cover'));
          if (r.errors.length) setMsg({ ok: false, text: `${t('templates.importErrors')} ${r.errors.join(' · ')}` });
        })}>{t('templates.importFile')}</button>
        <SaveAsButton label={t('templates.saveAs')} onSave={saveAsTemplate} />
        <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.close')}</button>
        <button type="button" className="btn" onClick={() => void save().then(close)} disabled={busy}>{t('settings.save')}</button>
        <button type="button" className="btn primary" onClick={() => void exportPdf()} disabled={busy}>{busy ? t('export.working') : t('cover.export')}</button>
      </>}>
      <div className="cover-dialog">
        <div className="layout-form">
          <div className="tabs" role="tablist">
            {(['design', 'text', 'image', 'print'] as Tab[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t(`cover.tabs.${k}`)}</button>
            ))}
          </div>

          {tab === 'design' && (
            <div className="form">
              <div className="cover-gallery">
                {COVER_TEMPLATES.map((tp) => (
                  <button key={tp.id} type="button" className={`cover-card ${c.template === tp.id ? 'on' : ''}`} onClick={() => setC(applyCoverTemplate(c, tp))}>
                    <CoverView cover={applyCoverTemplate(c, tp)} page={info.layout.page} pages={pages} text={text} width={96} frontOnly />
                    <span>{tp.name[lang]}</span>
                  </button>
                ))}
                {userTpl.map((u) => (
                  <div key={u.id} className={`cover-card user ${c.template === u.id ? 'on' : ''}`}>
                    <button type="button" onClick={() => setC({ ...c, ...(u.data as Partial<CoverSettings>), template: u.id })}>
                      <CoverView cover={{ ...c, ...(u.data as Partial<CoverSettings>) }} page={info.layout.page} pages={pages} text={text} width={96} frontOnly />
                      <span>{u.name}</span>
                    </button>
                    <button type="button" className="icon-btn exp" title={t('templates.exportFile')} aria-label={t('templates.exportFile')}
                      onClick={() => void api('templates:export', u.id)}>⤓</button>
                    <button type="button" className="icon-btn del" title={t('common.delete')}
                      onClick={() => void api('templates:delete', u.id).then(() => api('templates:list', 'cover')).then(setUserTpl)}>✕</button>
                  </div>
                ))}
              </div>
              <div className="grid2">
                <label className="field"><span className="field-label">{t('cover.bg')}</span>
                  <input type="color" className="input color" value={c.colors.bg} onChange={(e) => set('colors', { ...c.colors, bg: e.target.value })} /></label>
                <label className="field"><span className="field-label">{t('cover.fg')}</span>
                  <input type="color" className="input color" value={c.colors.fg} onChange={(e) => set('colors', { ...c.colors, fg: e.target.value })} /></label>
                <label className="field"><span className="field-label">{t('cover.accent')}</span>
                  <input type="color" className="input color" value={c.colors.accent} onChange={(e) => set('colors', { ...c.colors, accent: e.target.value })} /></label>
                <span />
                <label className="field"><span className="field-label">{t('cover.titleFont')}</span>{famSelect(c.fonts.title, (v) => set('fonts', { ...c.fonts, title: v }))}</label>
                <label className="field"><span className="field-label">{t('cover.textFont')}</span>{famSelect(c.fonts.text, (v) => set('fonts', { ...c.fonts, text: v }))}</label>
              </div>
            </div>
          )}

          {tab === 'text' && (
            <div className="form">
              <p className="hint">{t('cover.textHint')}</p>
              <div className="grid2">
                {textField('title', info.frontMatter.title || info.settings.title)}
                {textField('subtitle', info.frontMatter.subtitle)}
                {textField('authors', info.frontMatter.authors || info.settings.author)}
                {textField('publisher', info.frontMatter.publisher)}
              </div>
              <label className="field"><span className="field-label">{t('cover.backText')}</span>
                <textarea className="input" dir="auto" rows={8} value={c.backText} onChange={(e) => set('backText', e.target.value)} /></label>
            </div>
          )}

          {tab === 'image' && (
            <div className="form">
              <p className="hint">{t('cover.imageHint')}</p>
              <div className="row">
                <button type="button" className="btn" onClick={() => void api('media:import').then((m) => { if (m[0]) set('imageId', m[0].id); })}>{t('cover.chooseImage')}</button>
                {c.imageId && <button type="button" className="btn" onClick={() => set('imageId', null)}>{t('cover.removeImage')}</button>}
              </div>
              <label className="inline">{t('cover.opacity')}
                <input type="range" min={0.1} max={1} step={0.05} value={c.imageOpacity} onChange={(e) => set('imageOpacity', Number(e.target.value))} />
                <span className="muted">{Math.round(c.imageOpacity * 100)}%</span></label>
            </div>
          )}

          {tab === 'print' && (
            <div className="form">
              <fieldset>
                <legend>{t('cover.spine')}</legend>
                <label className="check"><input type="checkbox" checked={c.pageCount === null} onChange={(e) => set('pageCount', e.target.checked ? null : pages)} /> {t('cover.autoPages')}</label>
                <div className="grid2">
                  <label className="field"><span className="field-label">{t('cover.pages')}</span>
                    <input className="input" type="number" min={1} max={5000} disabled={c.pageCount === null} value={pages}
                      onChange={(e) => set('pageCount', Math.max(1, Number(e.target.value) || 1))} /></label>
                  <label className="field"><span className="field-label">{t('cover.thickness')} (mm)</span>
                    <input className="input" type="number" min={0.04} max={0.3} step={0.005} value={c.paperThickness}
                      onChange={(e) => set('paperThickness', Math.min(0.3, Math.max(0.04, Number(e.target.value) || 0.1)))} /></label>
                </div>
                <p className="hint">{t('cover.spineIs', { mm: spineWidth(pages, c.paperThickness) })}{!pagesKnown && ` — ${t('cover.estimated')}`}</p>
                <label className="check"><input type="checkbox" checked={c.spineText} onChange={(e) => set('spineText', e.target.checked)} /> {t('cover.spineText')}</label>
              </fieldset>
              <label className="check"><input type="checkbox" checked={c.barcode} onChange={(e) => set('barcode', e.target.checked)} /> {t('cover.barcode')}</label>
              <p className="hint">{ean ? `ISBN ${ean}` : t('cover.noIsbn')}</p>
              <fieldset>
                <legend>{t('layout.pdf')}</legend>
                <label className="check"><input type="checkbox" checked={c.cropMarks} onChange={(e) => set('cropMarks', e.target.checked)} /> {t('layout.cropMarks')}</label>
                <label className="field"><span className="field-label">{t('layout.bleed')} (mm)</span>
                  <input className="input tiny" type="number" min={0} max={10} step={0.5} value={c.bleed} onChange={(e) => set('bleed', Math.max(0, Math.min(10, Number(e.target.value) || 0)))} /></label>
              </fieldset>
            </div>
          )}
        </div>
        <div className="cover-preview" ref={previewRef}>
          <CoverView cover={c} page={info.layout.page} pages={pages} text={text} width={pw} />
          <div className="cover-legend">
            <span>{text.dir === 'rtl' ? t('cover.front') : t('cover.back')}</span>
            <span>{t('cover.spine')} {spineWidth(pages, c.paperThickness)} mm</span>
            <span>{text.dir === 'rtl' ? t('cover.back') : t('cover.front')}</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
