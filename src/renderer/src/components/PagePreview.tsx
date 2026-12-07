/**
 * Live preview: the edited entry among its neighbours, typeset like a
 * printed two-column dictionary page with guide words in the running head.
 * Unsaved edits appear immediately. (Full paged output arrives in phase 2.)
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sourceLanguage, targetLanguages, type EntryDoc } from '@shared/types';
import { renderEntryHtml, renderFootnotesHtml } from '@shared/layout/entryHtml';
import { formatNumber } from '@shared/lang/numerals';
import { isRtlLanguage } from '@shared/lang/sortKey';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { renderContext } from '../lib/labels';

const BEFORE = 4;
const AFTER = 9;
const ENTRIES_PER_PAGE = 14; // rough estimate for the page number shown

export function PagePreview() {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info);
  const entries = useApp((s) => s.entries);
  const selectedId = useApp((s) => s.selectedId);
  const doc = useApp((s) => s.doc);
  const select = useApp((s) => s.select);
  const [neighbours, setNeighbours] = useState<EntryDoc[]>([]);

  const windowIds = useMemo(() => {
    const ids = entries.map((e) => e.id);
    const i = selectedId ? ids.indexOf(selectedId) : -1;
    if (i < 0) return ids.slice(0, AFTER);
    return ids.slice(Math.max(0, i - BEFORE), i + AFTER);
  }, [entries, selectedId]);

  useEffect(() => {
    let live = true;
    const h = setTimeout(() => {
      void api('entries:getMany', windowIds).then((docs) => { if (live) setNeighbours(docs); });
    }, 80);
    return () => { live = false; clearTimeout(h); };
  }, [windowIds]);

  if (!info) return null;
  const src = sourceLanguage(info.settings);
  const ctx = renderContext({
    sourceLang: src, targetLangs: targetLanguages(info.settings), fields: info.fields,
    showRoot: info.settings.showRoot, activeId: selectedId ?? undefined,
  });

  // Replace the stored version of the edited entry with the live one.
  let pageDocs = neighbours.map((n) => (doc && n.id === doc.id ? doc : n));
  if (doc && !pageDocs.some((n) => n.id === doc.id)) pageDocs = [...pageDocs, doc];
  pageDocs = pageDocs.filter((d) => d.headword.trim());

  const first = pageDocs[0]?.headword ?? '';
  const last = pageDocs.at(-1)?.headword ?? '';
  const chapter = entries.find((e) => e.id === selectedId)?.chapter ?? entries[0]?.chapter ?? '';
  const pos = Math.max(0, entries.findIndex((e) => e.id === selectedId));
  const pageNo = formatNumber(Math.floor(pos / ENTRIES_PER_PAGE) + 1, ctx.numerals);
  const html = pageDocs.map((d) => renderEntryHtml(d, ctx)).join('');
  const notes = renderFootnotesHtml(pageDocs, ctx);
  const dir = isRtlLanguage(src) ? 'rtl' : 'ltr';

  return (
    <aside className="preview-pane" aria-label={t('preview.title')}>
      <div className="preview-scroll">
        <div className="page" dir={dir} lang={src}>
          <header className="running-head">
            <span className="guide">{first}</span>
            <span className="chapter-mark">{chapter}</span>
            <span className="guide">{last}</span>
          </header>
          <div
            className="page-body"
            onClick={(e) => {
              const id = (e.target as HTMLElement).closest('article')?.getAttribute('data-id');
              if (id && id !== selectedId) void select(id);
            }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
          {notes && <footer className="page-notes" dangerouslySetInnerHTML={{ __html: notes }} />}
          <div className="folio">{pageNo}</div>
          <div className="thumb" style={{ top: `${12 + (pos / Math.max(1, entries.length)) * 70}%` }}>{chapter}</div>
        </div>
      </div>
      <p className="preview-note" lang={i18n.language}>{t('preview.note')}</p>
    </aside>
  );
}
