/**
 * Full-screen preview of the whole book (front matter, dictionary body,
 * reverse indexes) exactly as it will be exported to PDF.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDoc, MediaInfo } from '@shared/types';
import type { PlanInput } from '@shared/layout/plan';
import type { PaginateResult } from '../../layout/paginator';
import { useApp } from '../../stores/app';
import { api } from '../../lib/api';
import { PagedBook } from './PagedBook';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5] as const;

export function BookPreview() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = useCallback(() => useApp.getState().setDialog(null), []);
  const [entries, setEntries] = useState<EntryDoc[] | null>(null);
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [spread, setSpread] = useState(true);
  const [front, setFront] = useState(true);
  const [indexes, setIndexes] = useState(true);
  const [marks, setMarks] = useState(false);
  const [result, setResult] = useState<PaginateResult | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void (async () => {
      await useApp.getState().flush();
      const all = await api('entries:loadAll', null);
      const ids = [...new Set(all.flatMap((e) => e.images.map((i) => i.mediaId)))];
      setMedia(ids.length ? await api('media:info', ids) : []);
      setEntries(all);
    })();
  }, []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [close]);

  const input = useMemo((): PlanInput | null => entries && ({
    settings: info.settings, fields: info.fields, layout: info.layout, frontMatter: info.frontMatter,
    entries, media, includeFrontMatter: front, includeIndexes: indexes,
  }), [entries, media, info, front, indexes]);

  const goTo = (n: number) => {
    bodyRef.current?.querySelector<HTMLElement>(`.paged-box[data-page="${n}"]`)?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="book-view" role="dialog" aria-modal="true" aria-label={t('book.preview')}>
      <header className="book-bar">
        <strong>{t('book.preview')}</strong>
        <span className="muted">{result ? t('book.pages', { n: result.pages.length }) : '…'}</span>
        <label className="inline">{t('book.goTo')}
          <input className="input tiny" type="number" min={1} max={result?.pages.length ?? 1}
            onKeyDown={(e) => { if (e.key === 'Enter') goTo(Number((e.target as HTMLInputElement).value)); }} />
        </label>
        <span className="spacer" />
        <label className="check"><input type="checkbox" checked={front} onChange={(e) => setFront(e.target.checked)} /> {t('book.frontMatter')}</label>
        <label className="check"><input type="checkbox" checked={indexes} onChange={(e) => setIndexes(e.target.checked)} /> {t('book.indexes')}</label>
        <label className="check"><input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} /> {t('book.cropMarks')}</label>
        <label className="check"><input type="checkbox" checked={spread} onChange={(e) => setSpread(e.target.checked)} /> {t('book.spread')}</label>
        <select className="input" value={String(zoom)} onChange={(e) => setZoom(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>
          <option value="fit">{t('book.fit')}</option>
          {ZOOMS.map((z) => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}
        </select>
        <button type="button" className="btn" onClick={() => useApp.getState().setDialog('layout')}>{t('book.layout')}</button>
        <button type="button" className="btn primary" onClick={() => useApp.getState().setDialog('export')}>{t('book.export')}</button>
        <button type="button" className="icon-btn" onClick={close} aria-label={t('common.close')}>✕</button>
      </header>
      <div className="book-body" ref={bodyRef}>
        <PagedBook input={input} scale={zoom} spread={spread} debounce={0}
          bleed={marks ? info.layout.pdf.bleed : 0} cropMarks={marks}
          emptyText={t('book.loading')}
          onResult={(r) => { setResult(r); if (r && front && indexes) useApp.setState({ bookPages: r.pages.length }); }}
          onEntryClick={(id) => { close(); void useApp.getState().select(id); }} />
      </div>
    </div>
  );
}
