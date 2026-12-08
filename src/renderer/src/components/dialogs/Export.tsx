/** Export the dictionary to PDF (print-ready) or Word. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExportFormat, ExportOptions, ExportResult } from '@shared/layout/job';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

export function ExportDialog() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = () => { if (!busy) useApp.getState().setDialog(null); };
  const [chapters, setChapters] = useState<string[]>([]);
  const [o, setO] = useState<ExportOptions>({
    format: 'pdf', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true,
    cropMarks: info.layout.pdf.cropMarks, bleed: info.layout.pdf.bleed,
  });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState<ExportResult | null>(null);
  const [error, setError] = useState('');
  const set = <K extends keyof ExportOptions>(k: K, v: ExportOptions[K]) => setO((p) => ({ ...p, [k]: v }));

  useEffect(() => { void api('project:chapters').then(setChapters); }, []);
  useEffect(() => window.lex.on((e) => {
    if (e.type === 'export-progress') setProgress(e.total ? e.done / e.total : 0);
  }), []);

  const run = async () => {
    setBusy(true); setError(''); setDone(null); setProgress(0);
    try {
      await useApp.getState().flush();
      const r = await api('export:run', o);
      if (r) { setDone(r); if (r.format === 'pdf' && o.includeFrontMatter && o.includeIndexes && !o.chapters.length && !o.approvedOnly) useApp.setState({ bookPages: r.pages }); }
    } catch (err) {
      setError(String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };

  const allChapters = o.chapters.length === 0;
  const table = o.format === 'xlsx' || o.format === 'csv';
  const toggleChapter = (c: string, on: boolean) => {
    const cur = allChapters ? chapters : o.chapters;
    const next = on ? [...cur, c] : cur.filter((x) => x !== c);
    set('chapters', next.length === chapters.length ? [] : next);
  };

  return (
    <Modal title={t('export.title')} onClose={close}
      footer={<>
        {error && <span className="err">{error}</span>}
        {done && <span className="ok">{t(done.format === 'pdf' || done.format === 'cover' ? 'export.done' : 'export.doneEntries', { n: done.pages })}
          <button type="button" className="btn small" onClick={() => void api('app:reveal', done.path)}>{t('export.reveal')}</button></span>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.close')}</button>
        <button type="button" className="btn primary" onClick={() => void run()} disabled={busy || (!allChapters && !o.chapters.length)}>
          {busy ? t('export.working') : t('export.run')}
        </button>
      </>}>
      <div className="form">
        <div className="seg big" role="radiogroup">
          {(['pdf', 'docx', 'epub', 'xlsx', 'csv', 'cover'] as ExportFormat[]).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={o.format === f} className={o.format === f ? 'on' : ''} onClick={() => set('format', f)}>
              {t(`export.${f}`)}
            </button>
          ))}
        </div>
        <p className="hint">{t(`export.${o.format}Hint`)}</p>

        {o.format !== 'cover' && (<>
        <fieldset>
          <legend>{t('export.content')}</legend>
          {!table && <>
          <label className="check"><input type="checkbox" checked={o.includeFrontMatter} onChange={(e) => set('includeFrontMatter', e.target.checked)} /> {t('book.frontMatter')}</label>
          <label className="check"><input type="checkbox" checked={o.includeIndexes} onChange={(e) => set('includeIndexes', e.target.checked)} /> {t('book.indexes')}</label>
          </>}
          <label className="check"><input type="checkbox" checked={o.approvedOnly} onChange={(e) => set('approvedOnly', e.target.checked)} /> {t('export.approvedOnly')}</label>
        </fieldset>

        <fieldset>
          <legend>{t('export.chapters')}</legend>
          <label className="check"><input type="checkbox" checked={allChapters} onChange={(e) => set('chapters', e.target.checked ? [] : [chapters[0]].filter(Boolean))} /> {t('export.allChapters')}</label>
          <div className="chapter-picks">
            {chapters.map((c) => (
              <label key={c} className={`chip ${allChapters || o.chapters.includes(c) ? 'on' : ''}`}>
                <input type="checkbox" checked={allChapters || o.chapters.includes(c)} onChange={(e) => toggleChapter(c, e.target.checked)} />{c || '؟'}
              </label>
            ))}
          </div>
        </fieldset>

        </>)}
        {(o.format === 'pdf' || o.format === 'cover') && (
          <fieldset>
            <legend>{t('layout.pdf')}</legend>
            <label className="check"><input type="checkbox" checked={o.cropMarks} onChange={(e) => set('cropMarks', e.target.checked)} /> {t('layout.cropMarks')}</label>
            <label className="field"><span className="field-label">{t('layout.bleed')} (mm)</span>
              <input className="input tiny" type="number" min={0} max={10} step={0.5} value={o.bleed}
                onChange={(e) => set('bleed', Math.max(0, Math.min(10, Number(e.target.value) || 0)))} /></label>
          </fieldset>
        )}

        {busy && <div className="progress"><span className="bar wide"><span style={{ width: `${Math.round(progress * 100)}%` }} /></span> {Math.round(progress * 100)}%</div>}
      </div>
    </Modal>
  );
}
