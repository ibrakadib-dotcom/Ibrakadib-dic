/**
 * Pagination engine for dictionary pages.
 *
 * Takes a publication plan (sections of blocks, see shared/layout/plan.ts)
 * and lays it out into fixed-size page elements:
 *
 *  - fills 1–3 columns per page, block by block, measuring real layout;
 *  - splits long entries between columns/pages at a word boundary
 *    (the continuation has no hanging indent);
 *  - keeps chapter headings with the following text; in "newPage" mode a
 *    chapter starts a new page with a full-width heading band;
 *  - places footnotes at the foot of the column where the entry starts,
 *    numbered per page or through the whole book;
 *  - records guide words (first and last headword on each page) for the
 *    running head, and the page of every entry for the indexes and TOC;
 *  - mirrors inner/outer margins on facing pages (binding on the right for
 *    RTL books), draws thumb-index tabs on the outer edge, bleed and crop marks.
 *
 * The same code renders the in-app preview and the PDF, so they match.
 */
import type { Block, Plan, Section } from '@shared/layout/plan';
import type { LayoutSettings } from '@shared/layout/settings';
import { formatNumber } from '@shared/lang/numerals';
import { escapeHtml } from '@shared/layout/entryHtml';

export interface PaginateOptions {
  layout: LayoutSettings;
  plan: Plan;
  /** Element that receives the page sheets. Must be attached to the document. */
  container: HTMLElement;
  bleed?: number;
  cropMarks?: boolean;
  onProgress?: (done: number, total: number) => void;
  /** Set .cancelled = true to stop early. */
  signal?: { cancelled: boolean };
}

export interface PageInfo {
  /** 1-based physical page number in the book. */
  number: number;
  label: string;
  section: string;
  first: string;
  last: string;
  chapter: string;
  blank: boolean;
  sheet: HTMLElement;
}

export interface PaginateResult {
  pages: PageInfo[];
  /** Entry id → printed page label. */
  entryPage: Map<string, string>;
  /** Entry id → page index in `pages`. */
  entryPageIndex: Map<string, number>;
  /** TOC anchor ('chapter:ك', 'sec:intro', …) → printed page label. */
  anchors: Map<string, string>;
  /** Sheet size in mm (trim + 2 × (bleed + crop-mark slug)). */
  sheet: { width: number; height: number };
}

interface Col { el: HTMLElement; body: HTMLElement; notes: HTMLElement }

interface Page {
  info: PageInfo;
  area: HTMLElement;
  rh: HTMLElement;
  band: HTMLElement;
  colsEl: HTMLElement;
  cols: Col[];
  colIdx: number;
  section: Section;
  firstGuide?: string;
  lastGuide?: string;
  contGuide?: string;
  noteCounter: number;
}

const SLUG = 10; // mm reserved around the bleed for crop marks
const MARK = 5; // crop mark length (mm)

const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));

function html(s: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = s.trim();
  return t.content.firstElementChild as HTMLElement;
}

function div(cls: string, parent?: HTMLElement): HTMLElement {
  const d = document.createElement('div');
  d.className = cls;
  parent?.appendChild(d);
  return d;
}

// ───────────────────────── text splitting ─────────────────────────

function maxBottom(range: Range): number {
  let b = -Infinity;
  for (const r of range.getClientRects()) if (r.height > 0 && r.bottom > b) b = r.bottom;
  return b;
}

/**
 * Where to split `el` so that its first part ends above `limit` (viewport y).
 * Returns null when not even one word fits.
 */
function findBreak(el: HTMLElement, limit: number): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let seenText = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    const len = t.data.length;
    if (!len) continue;
    range.setStart(t, 0);
    range.setEnd(t, len);
    if (maxBottom(range) <= limit) { if (t.data.trim()) seenText = true; continue; }
    // Largest prefix of this text node that still fits.
    let lo = 0;
    let hi = len;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      range.setEnd(t, mid);
      if (maxBottom(range) <= limit) lo = mid; else hi = mid - 1;
    }
    // Back up to the last whitespace so no word is cut.
    let k = lo;
    while (k > 0 && !/\s/.test(t.data[k - 1])) k--;
    if (k > 0 && t.data.slice(0, k).trim()) return { node: t, offset: k };
    if (k > 0 && seenText) return { node: t, offset: k };
    return seenText ? { node: t, offset: 0 } : null;
  }
  return null;
}

/** Move everything after (node, offset) into a shallow copy of `root`, which is returned. */
function splitAt(root: HTMLElement, node: Text, offset: number): HTMLElement {
  const after = node.splitText(offset);
  let carry: Node[] = [after];
  for (let s = after.nextSibling; s; s = s.nextSibling) carry.push(s);
  let parent = after.parentNode as HTMLElement;
  while (parent !== root) {
    const clone = parent.cloneNode(false) as HTMLElement;
    for (const c of carry) clone.appendChild(c);
    carry = [clone];
    for (let s = parent.nextSibling; s; s = s.nextSibling) carry.push(s);
    parent = parent.parentNode as HTMLElement;
  }
  const rest = root.cloneNode(false) as HTMLElement;
  for (const c of carry) rest.appendChild(c);
  // The continuation starts without leading spaces.
  const first = document.createTreeWalker(rest, NodeFilter.SHOW_TEXT).nextNode() as Text | null;
  if (first) first.data = first.data.replace(/^\s+/, '');
  return rest;
}

// ───────────────────────── paginator ─────────────────────────

export async function paginate(opts: PaginateOptions): Promise<PaginateResult> {
  const { layout: L, plan, container } = opts;
  const bleed = opts.cropMarks || opts.bleed ? (opts.bleed ?? 0) : 0;
  const slug = opts.cropMarks ? SLUG : 0;
  const trimW = L.page.width;
  const trimH = L.page.height;
  const sheet = { width: trimW + 2 * (bleed + slug), height: trimH + 2 * (bleed + slug) };
  const ltrBook = plan.bookDir === 'ltr';

  container.classList.add('lx-book');
  const pages: PageInfo[] = [];
  const entryPage = new Map<string, string>();
  const entryPageIndex = new Map<string, number>();
  const anchors = new Map<string, string>();
  const total = plan.sections.reduce((n, s) => n + s.blocks.length, 0);
  let done = 0;
  let frontNo = 0;
  let bodyNo = L.numbering.startAt - 1;
  let globalNotes = 0;
  let current: Page | null = null;

  /** Right-hand pages have the binding on their left. In RTL books odd pages are left-hand. */
  const isRightHand = (n: number) => (ltrBook ? n % 2 === 1 : n % 2 === 0);

  function makeSheet(n: number): { sheetEl: HTMLElement; trim: HTMLElement } {
    const s = div('lx-sheet', container);
    s.style.width = `${sheet.width}mm`;
    s.style.height = `${sheet.height}mm`;
    s.dataset.page = String(n);
    const trim = div('lx-trim', s);
    Object.assign(trim.style, { left: `${slug}mm`, top: `${slug}mm`, width: `${trimW + 2 * bleed}mm`, height: `${trimH + 2 * bleed}mm` });
    if (opts.cropMarks) drawCropMarks(s);
    return { sheetEl: s, trim };
  }

  function drawCropMarks(s: HTMLElement) {
    const x0 = slug + bleed;
    const y0 = slug + bleed;
    const x1 = x0 + trimW;
    const y1 = y0 + trimH;
    const gap = bleed + 1;
    const line = (x: number, y: number, w: number, h: number) => {
      const m = div('lx-crop', s);
      Object.assign(m.style, { left: `${x}mm`, top: `${y}mm`, width: `${w}mm`, height: `${h}mm` });
    };
    const t = 0.1; // ~0.3 pt
    for (const [x, sx] of [[x0, -1], [x1, 1]] as const) {
      for (const [y, sy] of [[y0, -1], [y1, 1]] as const) {
        line(sx < 0 ? x - gap - MARK : x + gap, y - t / 2, MARK, t); // horizontal
        line(x - t / 2, sy < 0 ? y - gap - MARK : y + gap, t, MARK); // vertical
      }
    }
  }

  function newPage(section: Section, blank = false): Page {
    if (current) finishPage(current);
    const n = pages.length + 1;
    const { sheetEl, trim } = makeSheet(n);
    const right = isRightHand(n);
    const left = bleed + (right ? L.margins.inner : L.margins.outer);
    const rightM = bleed + (right ? L.margins.outer : L.margins.inner);
    const area = div('lx-area', trim);
    Object.assign(area.style, { top: `${bleed + L.margins.top}mm`, bottom: `${bleed + L.margins.bottom}mm`, left: `${left}mm`, right: `${rightM}mm` });
    area.dir = section.dir;
    area.lang = section.lang;

    let label = '';
    if (section.kind === 'front') label = formatNumber(++frontNo, section.numerals);
    else label = formatNumber(++bodyNo, section.numerals);

    const rh = div('lx-rh', area);
    const band = div('lx-band', area);
    const colsEl = div(`lx-cols${L.columnRule && section.columns > 1 ? ' ruled' : ''}`, area);
    const cols: Col[] = [];
    for (let i = 0; i < section.columns; i++) {
      const el = div('lx-col', colsEl);
      cols.push({ el, body: div('lx-colbody', el), notes: div('lx-colnotes', el) });
    }
    const folio = div('lx-folio', area);
    if (L.folio === 'bottom' && section.folio && !blank) folio.textContent = label;

    const info: PageInfo = { number: n, label, section: section.key, first: '', last: '', chapter: '', blank, sheet: sheetEl };
    pages.push(info);
    const page: Page = { info, area, rh, band, colsEl, cols, colIdx: 0, section, noteCounter: 0 };
    current = page;
    return page;
  }

  function finishPage(p: Page) {
    const s = p.section;
    const first = p.firstGuide ?? p.contGuide ?? '';
    const last = p.lastGuide ?? p.contGuide ?? first;
    p.info.first = first;
    p.info.last = last;
    if (p.info.blank) { p.rh.remove(); return; }
    const folioTop = L.folio === 'top' && s.folio ? p.info.label : '';
    if (s.runningHead === 'guides' && (first || last)) {
      p.rh.innerHTML = `<span class="lx-rh-first">${escapeHtml(first)}</span><span class="lx-rh-mid">${escapeHtml(folioTop || p.info.chapter)}</span><span class="lx-rh-last">${escapeHtml(last)}</span>`;
    } else if (s.runningHead === 'title' && s.title) {
      p.rh.classList.add('lx-rh-title');
      p.rh.textContent = s.title;
    } else {
      p.rh.style.visibility = 'hidden';
    }
    if (s.thumbs && p.info.chapter) drawThumb(p);
  }

  function drawThumb(p: Page) {
    const n = plan.chapters.length;
    const i = plan.chapters.indexOf(p.info.chapter);
    if (i < 0 || !n) return;
    const usable = trimH - L.margins.top - L.margins.bottom;
    const tabH = Math.max(8, Math.min(16, usable / n));
    const slots = Math.max(1, Math.floor(usable / tabH));
    const right = isRightHand(p.info.number);
    const tab = div('lx-thumb', p.area.parentElement!);
    Object.assign(tab.style, {
      top: `${bleed + L.margins.top + (i % slots) * tabH}mm`,
      height: `${tabH}mm`,
      width: `${bleed + 7}mm`,
      [right ? 'right' : 'left']: '0',
      [right ? 'paddingLeft' : 'paddingRight']: '0',
    });
    tab.textContent = p.info.chapter;
  }

  const hasContent = (p: Page) => p.cols.some((c) => c.body.childElementCount > 0) || p.band.childElementCount > 0;

  function advanceColumn(): Page {
    const p = current!;
    if (p.colIdx < p.cols.length - 1) { p.colIdx++; return p; }
    return newPage(p.section);
  }

  function limitOf(col: Col): number {
    return col.body.getBoundingClientRect().bottom - 0.5;
  }

  function fits(el: HTMLElement, col: Col, extra = 0): boolean {
    const pad = parseFloat(getComputedStyle(el).paddingBottom) || 0;
    return el.getBoundingClientRect().bottom - pad + extra <= limitOf(col);
  }

  function numberNotes(p: Page, el: HTMLElement, notes: HTMLElement[]) {
    for (const n of notes) {
      const id = n.querySelector<HTMLElement>('.lx-fnno')?.dataset.fn;
      const num = L.footnotes === 'page' ? ++p.noteCounter : ++globalNotes;
      const label = formatNumber(num, p.section.numerals);
      n.querySelector('.lx-fnno')!.textContent = label;
      el.querySelectorAll<HTMLElement>(`.lx-fnref[data-fn="${CSS.escape(id ?? '')}"]`).forEach((r) => { r.textContent = label; });
    }
  }

  function unnumberNotes(p: Page, count: number) {
    if (L.footnotes === 'page') p.noteCounter -= count; else globalNotes -= count;
  }

  function recordPlacement(p: Page, block: Block, continued: boolean) {
    const label = p.info.label;
    if (block.anchor && !anchors.has(block.anchor)) anchors.set(block.anchor, label);
    if (block.entryId && !continued && !entryPage.has(block.entryId)) {
      entryPage.set(block.entryId, label);
      entryPageIndex.set(block.entryId, pages.length - 1);
    }
    if (block.chapter && !p.info.chapter) p.info.chapter = block.chapter;
    if (block.guide) {
      if (continued) { if (!p.firstGuide && !p.contGuide) p.contGuide = block.guide; }
      else { if (!p.firstGuide) p.firstGuide = block.guide; p.lastGuide = block.guide; }
    }
  }

  function fillPageRefs(el: HTMLElement) {
    el.querySelectorAll<HTMLElement>('.lx-pg[data-entry]').forEach((s) => { s.textContent = entryPage.get(s.dataset.entry!) ?? ''; });
  }

  /** Place one block, splitting it across columns/pages as needed. */
  function place(block: Block) {
    let p = current!;
    const s = p.section;

    if (block.kind === 'chapter' && s.chapterMode === 'newPage' && s.kind === 'body') {
      if (hasContent(p)) p = newPage(s);
      p.band.appendChild(html(block.html));
      p.info.chapter = block.chapter ?? '';
      recordPlacement(p, block, false);
      return;
    }

    let el = html(block.html);
    fillPageRefs(el);
    let continued = false;
    let notesHtml = block.footnotes ?? [];

    for (let guard = 0; guard < 10000; guard++) {
      p = current!;
      const col = p.cols[p.colIdx];
      const colEmpty = col.body.childElementCount === 0;
      const noteEls = notesHtml.map((n) => html(n.html));
      for (const n of noteEls) col.notes.appendChild(n);
      if (noteEls.length) numberNotes(p, el, noteEls);
      col.body.appendChild(el);

      // Headings must be followed by at least two lines of text in the same column.
      const keepWithNext = block.kind === 'chapter' || block.kind === 'heading';
      const lineH = parseFloat(getComputedStyle(col.body).lineHeight) || 14;
      if (fits(el, col, keepWithNext && !colEmpty ? 2 * lineH : 0)) {
        recordPlacement(p, block, continued);
        return;
      }

      const removeNotes = () => { noteEls.forEach((n) => n.remove()); if (noteEls.length) unnumberNotes(p, noteEls.length); };

      if (block.atomic || keepWithNext) {
        if (colEmpty) {
          // Taller than a whole column: shrink figures, accept other blocks as they are.
          const img = el.querySelector('img');
          if (img) {
            const avail = limitOf(col) - el.getBoundingClientRect().top - 20;
            img.style.maxHeight = `${Math.max(20, avail)}px`;
            img.style.width = 'auto';
            img.style.margin = '0 auto';
          }
          recordPlacement(p, block, continued);
          return;
        }
        el.remove();
        removeNotes();
        advanceColumn();
        continue;
      }

      // Text rects only cover the glyphs' content area, so a line can pass
      // findBreak while its line box (e.g. raised by a taller font on the same
      // line) still crosses the column end. Verify, and retry higher if needed.
      let limit = limitOf(col);
      let rest: HTMLElement | null = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const backup = el.cloneNode(true) as HTMLElement;
        const brk = findBreak(el, limit);
        if (!brk) break;
        rest = splitAt(el, brk.node, brk.offset);
        if (fits(el, col)) break;
        const pad = parseFloat(getComputedStyle(el).paddingBottom) || 0;
        limit -= el.getBoundingClientRect().bottom - pad - limitOf(col) + 0.5;
        el.replaceWith(backup);
        el = backup;
        rest = null;
      }
      if (!rest) {
        if (colEmpty) { recordPlacement(p, block, continued); return; } // unbreakable: let it overflow
        el.remove();
        removeNotes();
        advanceColumn();
        continue;
      }
      recordPlacement(p, block, continued);
      if (!rest.textContent?.trim()) return;
      rest.classList.add('lx-cont');
      el = rest;
      continued = true;
      notesHtml = []; // notes stay with the column where the entry starts
      advanceColumn();
    }
  }

  // ── run through the sections ──
  for (const section of plan.sections) {
    if (opts.signal?.cancelled) break;
    // Blank page so the section opens on a recto.
    const nextNo = pages.length + 1;
    const recto = (n: number) => n % 2 === 1;
    if (section.start === 'recto' && pages.length && !recto(nextNo)) newPage(section, true);
    const p = newPage(section);
    anchors.set(`sec:${section.key}`, p.info.label);

    if (section.fixed) {
      section.blocks.forEach((b, i) => {
        const page = i === 0 ? p : newPage(section);
        page.rh.style.visibility = 'hidden';
        page.colsEl.remove();
        const box = div('lx-fixed', page.area);
        box.style.flex = '1';
        box.appendChild(html(b.html));
        done++;
      });
      continue;
    }

    for (const block of section.blocks) {
      if (opts.signal?.cancelled) break;
      place(block);
      done++;
      if (done % 40 === 0) {
        opts.onProgress?.(done, total);
        await yieldToBrowser();
      }
    }
  }
  if (current) finishPage(current);

  // Table of contents: page numbers are known only now.
  container.querySelectorAll<HTMLElement>('.lx-tocpg[data-toc]').forEach((s) => { s.textContent = anchors.get(s.dataset.toc!) ?? ''; });
  opts.onProgress?.(total, total);
  return { pages, entryPage, entryPageIndex, anchors, sheet };
}
