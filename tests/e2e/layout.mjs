/**
 * Layout & export end-to-end test.
 * Seeds a project (≈600 entries with footnotes, long senses and an image),
 * exports PDF and Word, and inspects the real paginated pages of the hidden
 * print window:
 *   - no column overflows its box,
 *   - every entry starts exactly once, in dictionary order,
 *   - guide words equal the first/last headword starting on the page,
 *   - footnotes restart on each page,
 *   - PDF page count & size match, Word file is a valid docx.
 *
 *   npm run build && node tests/e2e/layout.mjs      (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-layout-'));
const out = { proj: join(work, 'layout.lexproj'), pdf: join(work, 'book.pdf'), docx: join(work, 'book.docx') };

const args = [join(root, 'out/main/index.js'), `--user-data-dir=${join(work, 'userdata')}`];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const app = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });

// Dialogs: the next save path is read from a global the test sets.
await app.evaluate(({ dialog, BrowserWindow }, icon) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__nextSave });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [icon] });
  // Keep the hidden print window alive after export so the test can inspect it.
  const destroy = BrowserWindow.prototype.destroy;
  BrowserWindow.prototype.destroy = function () {
    if (this.webContents.getURL().includes('print.html')) { globalThis.__printWin = this; return; }
    return destroy.call(this);
  };
}, join(root, 'build/icon.png'));
const setSave = (p) => app.evaluate((_e, p) => { globalThis.__nextSave = p; }, p);

const page = await app.firstWindow();
await page.waitForSelector('.welcome');
await setSave(out.proj);
const info = await page.evaluate(() => window.lex.invoke('project:new', { title: 'معجم الاختبار' }));
assert.ok(info, 'project created');

// Seed entries
const seeded = await page.evaluate(async () => {
  const [img] = await window.lex.invoke('media:import');
  const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
  const rnd = (n, s) => Array.from({ length: n }, (_, k) => letters[(s * 7 + k * 13 + s * k) % letters.length]).join('');
  const words = ['maison', 'livre', 'école', 'soleil', 'mer', 'route', 'jardin', 'arbre', 'fenêtre', 'porte'];
  const ids = [];
  for (let i = 0; i < 600; i++) {
    const id = crypto.randomUUID();
    ids.push(id);
    const senses = Array.from({ length: 1 + (i % 3) }, (_, s) => ({
      id: crypto.randomUUID(),
      definition: i % 17 === 0 ? 'تعريف طويل يمتد عبر عدة أسطر لاختبار تقسيم المدخل بين الأعمدة والصفحات '.repeat(6) : '',
      translations: [
        { id: crypto.randomUUID(), lang: 'fr', text: `${words[(i + s) % 10]} ${i}` },
        { id: crypto.randomUUID(), lang: 'en', text: `word ${i}.${s}` },
      ],
      examples: i % 5 === 0 ? [{ id: crypto.randomUUID(), texts: { ar: 'هذا مثال قصير للاستعمال', fr: 'Ceci est un exemple.' } }] : [],
      fields: {},
    }));
    await window.lex.invoke('entries:save', {
      id, headword: rnd(3 + (i % 4), i) + (i % 9 === 0 ? 'ة' : ''), sortAs: '', root: '', homonymNo: null,
      status: 'approved', aiFlag: false, fields: { pos: 'n' }, senses, relations: [],
      footnotes: i % 11 === 0 ? [{ id: crypto.randomUUID(), text: `حاشية للمدخل ${i}` }] : [],
      images: i === 40 && img ? [{ mediaId: img.id, sizePct: 60, align: 'center', caption: 'صورة توضيحية' }] : [],
    });
  }
  return ids.length;
});
assert.equal(seeded, 600);
const order = await page.evaluate(async () => (await window.lex.invoke('entries:list')).map((e) => e.id));
await page.evaluate((fm) => window.lex.invoke('project:saveFrontMatter', fm),
  { ...info.frontMatter, title: 'معجم الاختبار', authors: 'فريق الاختبار', reverseIndexes: ['fr'], toc: true, introduction: true, introductionText: 'مقدمة قصيرة.' });

const opts = { format: 'pdf', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true, cropMarks: true, bleed: 3 };

// ---- PDF
await setSave(out.pdf);
const t0 = Date.now();
const pdfRes = await page.evaluate((o) => window.lex.invoke('export:run', o), opts);
console.log(`PDF: ${pdfRes.pages} pages in ${Date.now() - t0} ms`);
assert.ok(pdfRes.pages > 10);

const pw = app.windows().find((w) => w.url().includes('print.html'));
assert.ok(pw, 'print window kept for inspection');
const report = await pw.evaluate(() => {
  const sheets = [...document.querySelectorAll('.lx-sheet')];
  const overflow = [];
  for (const s of sheets) {
    for (const b of s.querySelectorAll('.lx-colbody')) {
      // Ink must stay inside the column (trailing spacing may fall below it).
      const limit = b.getBoundingClientRect().bottom + 0.5;
      for (const c of b.children) {
        const pad = parseFloat(getComputedStyle(c).paddingBottom) || 0;
        if (c.getBoundingClientRect().bottom - pad > limit) overflow.push(`${s.dataset.page}:${c.className}`);
      }
    }
  }
  const starts = [];
  const guides = [];
  const fnPerPage = [];
  for (const s of sheets) {
    const heads = [...s.querySelectorAll('.lx-colbody .lx-entry:not(.lx-cont)')]
      .map((a) => ({ id: a.dataset.id, hw: a.querySelector('.lx-hw')?.textContent?.replace(/[¹²³⁰-⁹]/g, '').trim() }));
    starts.push(...heads.map((h) => h.id));
    const first = s.querySelector('.lx-rh-first')?.textContent;
    const last = s.querySelector('.lx-rh-last')?.textContent;
    if (heads.length) guides.push({ page: s.dataset.page, first, last, expFirst: heads[0].hw, expLast: heads.at(-1).hw });
    const nums = [...s.querySelectorAll('.lx-colnotes .lx-fnno')].map((n) => n.textContent.trim());
    if (nums.length) fnPerPage.push(nums);
  }
  return { pages: sheets.length, overflow, starts, guides, fnPerPage };
});
assert.equal(report.pages, pdfRes.pages);
assert.deepEqual(report.overflow, [], 'no column overflows');
assert.deepEqual(report.starts, order, 'every entry starts once, in dictionary order');
const badGuides = report.guides.filter((g) => g.first !== g.expFirst || g.last !== g.expLast);
assert.deepEqual(badGuides.slice(0, 3), [], 'guide words = first/last headword of the page');
assert.ok(report.fnPerPage.length > 3, 'footnotes printed');
const firstNums = new Set(report.fnPerPage.map((n) => n[0]));
assert.equal(firstNums.size, 1, 'footnote numbering restarts on every page');

// Screenshot a body spread for the docs
await pw.setViewportSize({ width: 900, height: 1200 });
const bodySheet = await pw.$(`.lx-sheet[data-page="${report.guides[Math.min(4, report.guides.length - 1)].page}"]`);
await bodySheet.screenshot({ path: join(shots, '10-print-page.png') });
await app.evaluate(() => { globalThis.__printWin?.close(); });

const pdf = await PDFDocument.load(readFileSync(out.pdf));
assert.equal(pdf.getPageCount(), pdfRes.pages, 'PDF page count');
const { width, height } = pdf.getPage(0).getSize();
const mm = (pt) => (pt * 25.4) / 72;
// B5 176×250 + 2 × (3 mm bleed + 10 mm slug)
assert.ok(Math.abs(mm(width) - 202) < 1 && Math.abs(mm(height) - 276) < 1, `sheet size ${mm(width)}×${mm(height)} mm`);

// ---- Word
await setSave(out.docx);
const docxRes = await page.evaluate((o) => window.lex.invoke('export:run', { ...o, format: 'docx' }), opts);
assert.equal(docxRes.format, 'docx');
const files = unzipSync(readFileSync(out.docx));
const doc = strFromU8(files['word/document.xml']);
assert.ok(doc.includes('<w:mirrorMargins/>') || strFromU8(files['word/settings.xml']).includes('mirrorMargins'), 'mirrored margins');
const headers = Object.keys(files).filter((f) => /^word\/header\d*\.xml$/.test(f)).map((f) => strFromU8(files[f])).join('');
assert.ok(headers.includes('STYLEREF'), 'guide words via STYLEREF');
assert.ok(files['word/footnotes.xml'], 'footnotes part');
assert.ok(Object.keys(files).some((f) => f.startsWith('word/media/')), 'image embedded');
assert.ok(doc.includes('<w:cols') && doc.includes('w:num="2"'), 'two columns');
console.log(`DOCX: ${(readFileSync(out.docx).length / 1024).toFixed(0)} KB`);

// ---- UI: book preview, layout dialog, front matter, export dialog
await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => localStorage.setItem('ui.lang', 'ar'));
await page.reload();
await page.waitForSelector('.entry-row');
await page.click('.entry-row >> nth=3');
await page.waitForSelector('.preview-pane .paged-box');
await page.waitForTimeout(600);
await page.screenshot({ path: join(shots, '11-side-preview.png') });

await page.keyboard.press('F5');
await page.waitForSelector('.book-view');
await page.waitForFunction(() => /\d/.test(document.querySelector('.book-bar .muted')?.textContent ?? ''), null, { timeout: 60000 });
const shown = await page.$$eval('.book-view .paged-box', (b) => b.length);
assert.equal(shown, pdfRes.pages, 'book preview has the same page count as the PDF (without crop marks)');
const bodyPage = report.guides[3].page;
await page.fill('.book-bar input[type=number]', bodyPage);
await page.press('.book-bar input[type=number]', 'Enter');
await page.waitForTimeout(300);
await page.screenshot({ path: join(shots, '12-book-preview.png') });
// Clicking an entry in the book selects it in the editor
const clicked = await page.$eval(`.book-view .paged-box[data-page="${bodyPage}"] .lx-entry`, (e) => e.dataset.id);
await page.click(`.book-view .paged-box[data-page="${bodyPage}"] .lx-entry[data-id="${clicked}"]`);
await page.waitForSelector('.book-view', { state: 'detached' });
const hw = await page.evaluate(async (id) => (await window.lex.invoke('entries:get', id)).headword, clicked);
await page.waitForFunction((w) => document.querySelector('.headword-input')?.value === w, hw);

await page.keyboard.press('Control+Shift+KeyL');
await page.waitForSelector('.layout-dialog .paged-box');
await page.click('.layout-dialog .seg button:has-text("3")');
await page.waitForTimeout(900);
const cols = await page.$eval('.layout-sample .paged-box .lx-cols', (c) => c.querySelectorAll(':scope > .lx-col').length);
assert.equal(cols, 3, 'sample page follows the column setting live');
await page.screenshot({ path: join(shots, '13-layout-dialog.png') });
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.layout-dialog', { state: 'detached' });
const savedCols = await page.evaluate(async () => (await window.lex.invoke('project:current')).layout.columns);
assert.equal(savedCols, 3, 'layout saved');

await page.keyboard.press('Control+Shift+KeyM');
await page.click('.tabs button >> nth=1');
// (Compare booleans, never element handles: inspecting a handle in a failed assert explodes in memory.)
const isbnFlagged = async () => (await page.$$('.modal input.invalid')).length > 0;
await page.fill('.modal input[dir=ltr]', '978-0-306-40615-7');
assert.equal(await isbnFlagged(), false, 'valid ISBN accepted');
await page.fill('.modal input[dir=ltr]', '978-0-306-40615-6');
assert.equal(await isbnFlagged(), true, 'invalid ISBN flagged');
await page.screenshot({ path: join(shots, '14-front-matter.png') });
await page.keyboard.press('Escape');

const pdf2 = join(work, 'book3.pdf');
await setSave(pdf2);
await page.keyboard.press('Control+KeyE');
await page.waitForSelector('.chapter-picks .chip');
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.modal-foot .ok', { timeout: 60000 });
await page.screenshot({ path: join(shots, '15-export.png') });
const pdf3 = await PDFDocument.load(readFileSync(pdf2));
console.log(`3-column PDF via the dialog: ${pdf3.getPageCount()} pages`);
assert.ok(pdf3.getPageCount() > 10 && pdf3.getPageCount() <= pdfRes.pages, 'three columns need no more pages than two');

await app.close();
console.log('E2E layout test passed ✔');
