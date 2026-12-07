/**
 * Virtualized entry list with chapter (باب) headers. Handles 100k+ entries.
 * Arrow keys move the selection when the list has focus.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useTranslation } from 'react-i18next';
import { sourceLanguage, targetLanguages, type EntrySummary } from '@shared/types';
import { isRtlLanguage } from '@shared/lang/sortKey';
import { formatRoot } from '@shared/lang/arabic/root';
import { useApp } from '../stores/app';

/** Fixed row heights (px) keep scrolling smooth and positions exact with 100k rows. */
const ROW_H = 54;
const CHAPTER_H = 38;

type Row = { kind: 'chapter'; chapter: string; count: number } | { kind: 'entry'; e: EntrySummary; index: number };

export function EntryList() {
  const { t } = useTranslation();
  const entries = useApp((s) => s.entries);
  const visibleIds = useApp((s) => s.visibleIds);
  const selectedId = useApp((s) => s.selectedId);
  const info = useApp((s) => s.info);
  const select = useApp((s) => s.select);
  const parentRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    if (!visibleIds) return entries;
    const set = new Set(visibleIds);
    return entries.filter((e) => set.has(e.id));
  }, [entries, visibleIds]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const counts = new Map<string, number>();
    for (const e of shown) counts.set(e.chapter, (counts.get(e.chapter) ?? 0) + 1);
    let last = '';
    shown.forEach((e, index) => {
      if (e.chapter !== last) { out.push({ kind: 'chapter', chapter: e.chapter, count: counts.get(e.chapter)! }); last = e.chapter; }
      out.push({ kind: 'entry', e, index });
    });
    return out;
  }, [shown]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (i) => (rows[i].kind === 'chapter' ? CHAPTER_H : ROW_H),
    overscan: 12,
  });

  // Keep the selected entry in view.
  useEffect(() => {
    if (!selectedId) return;
    const i = rows.findIndex((r) => r.kind === 'entry' && r.e.id === selectedId);
    if (i >= 0) virtualizer.scrollToIndex(i, { align: 'auto' });
  }, [selectedId, rows, virtualizer]);

  if (!info) return null;
  const src = sourceLanguage(info.settings);
  const tgt = targetLanguages(info.settings)[0] ?? 'fr';
  const rootMode = info.settings.sortMode === 'root';

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = shown.findIndex((x) => x.id === selectedId);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    const target = shown[Math.max(0, Math.min(shown.length - 1, next))];
    if (target) void select(target.id);
  };

  return (
    <div className="entry-list" ref={parentRef} tabIndex={0} onKeyDown={onKey} role="listbox" aria-label={t('menu.entry')}>
      {rows.length === 0 && <p className="empty-state small">{entries.length ? t('list.noMatch') : t('list.empty')}</p>}
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const r = rows[v.index];
          const style = { position: 'absolute' as const, top: 0, insetInlineStart: 0, width: '100%', height: v.size, transform: `translateY(${v.start}px)` };
          if (r.kind === 'chapter') {
            return (
              <div key={`c-${r.chapter}-${v.index}`} className="chapter-row" style={style}>
                <span lang={src}>{r.chapter}</span><small>{r.count}</small>
              </div>
            );
          }
          const e = r.e;
          return (
            <div
              key={e.id}
              role="option"
              aria-selected={e.id === selectedId}
              className={`entry-row ${e.id === selectedId ? 'selected' : ''}`}
              style={style}
              onClick={() => void select(e.id)}
            >
              <span className={`dot st-${e.status}`} title={t(`status.${e.status}`)} />
              <span className="hw" lang={src} dir={isRtlLanguage(src) ? 'rtl' : 'ltr'}>
                {e.headword}{e.homonymNo ? <sup>{e.homonymNo}</sup> : null}
              </span>
              {e.aiFlag && <span className="ai-flag" title={t('list.ai')}>✦</span>}
              <span className="gloss" lang={tgt} dir={isRtlLanguage(tgt) ? 'rtl' : 'ltr'}>
                {rootMode && e.root ? <span className="root-tag" lang="ar">{formatRoot(e.root)}</span> : null}
                {e.gloss}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
