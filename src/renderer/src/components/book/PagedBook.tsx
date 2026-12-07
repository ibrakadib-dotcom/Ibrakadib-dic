/**
 * Paged rendering of a publication plan, using the same paginator and CSS as
 * the PDF export, so what is shown here is what gets printed.
 *
 * Pagination runs off-screen into a fresh container and is swapped in when
 * finished, so the previous pages stay visible while a new layout is computed.
 * Pages are scaled with transforms (which do not affect layout), so zooming
 * never re-paginates.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { buildPlan, type PlanInput } from '@shared/layout/plan';
import { printCss } from '@shared/layout/printCss';
import { paginate, type PaginateResult } from '../../layout/paginator';
import { bookFamilies, loadPrintFonts } from '../../fonts';

const MM = 96 / 25.4;
let scopeSeq = 0;

export interface PagedBookProps {
  input: PlanInput | null;
  bleed?: number;
  cropMarks?: boolean;
  /** Zoom factor, or 'fit' to fit the page (or spread) width into the view. */
  scale: number | 'fit';
  spread?: boolean;
  activeId?: string | null;
  /** Scroll the page holding `activeId` into view after each layout. */
  followActive?: boolean;
  /** Wait this long after the last input change before re-paginating (ms). */
  debounce?: number;
  /** Show only the first pages (template thumbnails). */
  maxPages?: number;
  emptyText?: string;
  onResult?: (r: PaginateResult | null) => void;
  onEntryClick?: (id: string) => void;
}

export function PagedBook(props: PagedBookProps) {
  const { input, bleed = 0, cropMarks = false, scale, spread = false, activeId, followActive, debounce = 200 } = props;
  const { t } = useTranslation();
  const viewRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef<HTMLStyleElement | null>(null);
  const [scope] = useState(() => `pb-${++scopeSeq}`);
  const [result, setResult] = useState<PaginateResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [viewW, setViewW] = useState(0);
  const cbs = useRef(props);
  cbs.current = props;

  // Scoped copy of the print CSS for this instance (several can be open at once).
  useEffect(() => {
    const el = document.createElement('style');
    document.head.appendChild(el);
    styleRef.current = el;
    return () => el.remove();
  }, []);

  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const ro = new ResizeObserver(() => setViewW(v.clientWidth));
    ro.observe(v);
    return () => ro.disconnect();
  }, []);

  // Paginate whenever the input changes.
  useEffect(() => {
    if (!input) { setResult(null); pagesRef.current?.replaceChildren(); cbs.current.onResult?.(null); return; }
    const signal = { cancelled: false };
    const timer = setTimeout(() => void (async () => {
      const plan = buildPlan(input);
      styleRef.current!.textContent = `.${scope} { ${printCss(input.layout)} }`;
      await loadPrintFonts(bookFamilies(input.layout));
      if (signal.cancelled || !pagesRef.current) return;
      const work = document.createElement('div');
      work.className = 'paged-work lx-book';
      work.lang = plan.ctx.sourceLang;
      viewRef.current!.appendChild(work);
      let lastTick = 0;
      try {
        const r = await paginate({
          layout: input.layout, plan, container: work, bleed, cropMarks, signal,
          onProgress: (d, total) => {
            const now = performance.now();
            if (now - lastTick > 120) { lastTick = now; setProgress(d / Math.max(1, total)); }
          },
        });
        if (signal.cancelled) return;
        // Wrap every sheet in a box sized for the current zoom.
        const pages = pagesRef.current;
        pages.replaceChildren();
        pages.dir = plan.bookDir;
        pages.lang = plan.ctx.sourceLang;
        for (const p of r.pages.slice(0, cbs.current.maxPages ?? Infinity)) {
          const box = document.createElement('div');
          box.className = 'paged-box';
          box.dataset.page = String(p.number);
          box.appendChild(p.sheet);
          pages.appendChild(box);
        }
        setResult(r);
        cbs.current.onResult?.(r);
      } finally {
        work.remove();
        setProgress(null);
      }
    })(), debounce);
    setProgress((p) => p ?? 0);
    return () => { signal.cancelled = true; clearTimeout(timer); };
    // bleed/cropMarks change the sheet; everything else is inside `input`.
  }, [input, bleed, cropMarks, debounce, scope]);

  // Apply zoom / spread without re-paginating.
  const sheetW = result ? result.sheet.width * MM : 0;
  const sheetH = result ? result.sheet.height * MM : 0;
  const k = scale === 'fit'
    ? (sheetW ? Math.max(0.1, Math.min(2.5, (viewW - 40) / (sheetW * (spread ? 2 : 1)))) : 1)
    : scale;
  useLayoutEffect(() => {
    const pages = pagesRef.current;
    if (!pages || !result) return;
    pages.classList.toggle('spread', spread);
    for (const box of pages.children as HTMLCollectionOf<HTMLElement>) {
      box.style.width = `${sheetW * k}px`;
      box.style.height = `${sheetH * k}px`;
      (box.firstElementChild as HTMLElement).style.transform = `scale(${k})`;
    }
  }, [result, k, spread, sheetW, sheetH]);

  // Highlight the active entry (and bring its page into view).
  useEffect(() => {
    const pages = pagesRef.current;
    if (!pages || !result) return;
    pages.querySelectorAll('.lx-active').forEach((e) => e.classList.remove('lx-active'));
    if (!activeId) return;
    const els = pages.querySelectorAll<HTMLElement>(`.lx-entry[data-id="${CSS.escape(activeId)}"]`);
    els.forEach((e) => e.classList.add('lx-active'));
    if (followActive && els[0]) {
      const box = els[0].closest<HTMLElement>('.paged-box');
      const view = viewRef.current!;
      if (box) view.scrollTop = box.offsetTop - 12;
    }
  }, [activeId, result, followActive, k]);

  return (
    <div className={`paged ${scope}`} ref={viewRef}
      onClick={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('.lx-entry')?.dataset.id;
        if (id) cbs.current.onEntryClick?.(id);
      }}>
      {progress !== null && (
        <div className="paged-busy" role="status">
          {t('book.paginating')}
          <span className="bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></span>
        </div>
      )}
      {!input && props.emptyText && <div className="paged-empty">{props.emptyText}</div>}
      <div className="paged-pages lx-book" ref={pagesRef} />
    </div>
  );
}

/** Page number (1-based) of the page in view, for page counters. */
export function scrollToPage(view: HTMLElement | null, n: number): void {
  const box = view?.querySelector<HTMLElement>(`.paged-box[data-page="${n}"]`);
  if (box) box.scrollIntoView({ block: 'start' });
}
