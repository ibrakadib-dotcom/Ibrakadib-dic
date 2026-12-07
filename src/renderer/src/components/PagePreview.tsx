/**
 * Live page preview: the edited entry among its neighbours, laid out by the
 * real paginator with the project's page settings (columns, fonts, guide
 * words, footnotes, figures). Unsaved edits appear after a short pause.
 * Page numbers are estimated; the book preview (F5) paginates the whole book.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDoc, MediaInfo } from '@shared/types';
import type { PlanInput } from '@shared/layout/plan';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { PagedBook } from './book/PagedBook';

const BEFORE = 12;
const AFTER = 30;

export function PagePreview() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info);
  const entries = useApp((s) => s.entries);
  const selectedId = useApp((s) => s.selectedId);
  const doc = useApp((s) => s.doc);
  const select = useApp((s) => s.select);
  const [neighbours, setNeighbours] = useState<EntryDoc[]>([]);
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const perPage = useRef(20);

  const pos = selectedId ? entries.findIndex((e) => e.id === selectedId) : -1;
  const from = Math.max(0, pos - BEFORE);
  const windowIds = useMemo(() => entries.slice(from, (pos < 0 ? 0 : pos) + AFTER).map((e) => e.id), [entries, from, pos]);

  useEffect(() => {
    let live = true;
    const h = setTimeout(() => {
      void api('entries:getMany', windowIds).then((docs) => { if (live) setNeighbours(docs); });
    }, 80);
    return () => { live = false; clearTimeout(h); };
  }, [windowIds]);

  // The edited entry replaces its stored version (live edits).
  const docs = useMemo(() => {
    let list = neighbours.map((n) => (doc && n.id === doc.id ? doc : n));
    if (doc && !list.some((n) => n.id === doc.id)) list = [...list, doc];
    return list.filter((d) => d.headword.trim());
  }, [neighbours, doc]);

  const mediaKey = docs.flatMap((d) => d.images.map((i) => i.mediaId)).join(',');
  useEffect(() => {
    const ids = mediaKey ? [...new Set(mediaKey.split(','))] : [];
    if (!ids.length) { setMedia([]); return; }
    void api('media:info', ids).then(setMedia);
  }, [mediaKey]);

  const allChapters = useMemo(() => [...new Set(entries.map((e) => e.chapter))], [entries]);

  const input = useMemo((): PlanInput | null => {
    if (!info || !docs.length) return null;
    const prev = from > 0 ? entries[from - 1]?.chapter : undefined;
    const startAt = Math.max(1, Math.floor(from / perPage.current) + 1);
    return {
      settings: info.settings, fields: info.fields, frontMatter: info.frontMatter, entries: docs, media,
      layout: { ...info.layout, bodyOnRecto: false, numbering: { ...info.layout.numbering, startAt } },
      includeFrontMatter: false, includeIndexes: false,
      continuesChapter: prev, allChapters,
    };
  }, [info, docs, media, from, entries, allChapters]);

  if (!info) return null;
  return (
    <aside className="preview-pane" aria-label={t('preview.title')}>
      <div className="preview-head">
        <span>{t('preview.title')}</span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={() => useApp.getState().setDialog('layout')}>{t('book.layout')}</button>
        <button type="button" className="btn small" onClick={() => useApp.getState().setDialog('book')}>{t('book.preview')}</button>
      </div>
      <PagedBook input={input} scale="fit" activeId={selectedId} followActive debounce={350}
        emptyText={t('list.empty')}
        onResult={(r) => { if (r && r.pages.length) perPage.current = Math.max(4, docs.length / r.pages.length); }}
        onEntryClick={(id) => { if (id !== selectedId) void select(id); }} />
      <p className="preview-note">{t('preview.note')}</p>
    </aside>
  );
}
