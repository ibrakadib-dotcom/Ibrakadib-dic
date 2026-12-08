/**
 * Phase 3 end-to-end test: fonts, text styles, templates and cover.
 *   - imports a TTF (plus a WOFF2 that must be refused) through the Fonts dialog,
 *     uses it for Latin text and checks it is embedded in the PDF and the DOCX;
 *   - applies an interior template from the gallery and saves a user template;
 *   - designs a cover and exports it: page size = 2 × trim + spine + 2 × (bleed + slug).
 *
 *   npm run build && node tests/e2e/design.mjs      (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import { existsSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-design-'));
const out = { proj: join(work, 'design.lexproj'), pdf: join(work, 'book.pdf'), docx: join(work, 'book.docx'), cover: join(work, 'cover.pdf') };

// A TTF with a family name of its own when the system has DejaVu (GitHub runners do);
// otherwise a bundled WOFF, which then merges into its bundled family.
const dejavu = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const fontFile = existsSync(dejavu) ? dejavu : join(root, 'node_modules/@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff');
const fontFamily = existsSync(dejavu) ? 'DejaVu Sans' : 'Noto Serif';
const woff2 = join(root, 'node_modules/@fontsource/amiri/files/amiri-arabic-400-normal.woff2');

const args = [join(root, 'out/main/index.js'), `--user-data-dir=${join(work, 'userdata')}`];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const app = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });
await app.evaluate(({ dialog }) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__nextSave });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: globalThis.__nextOpen ?? [] });
});
const setSave = (p) => app.evaluate((_e, p) => { globalThis.__nextSave = p; }, p);
const setOpen = (files) => app.evaluate((_e, f) => { globalThis.__nextOpen = f; }, files);
const current = () => page.evaluate(() => window.lex.invoke('project:current'));

const page = await app.firstWindow();
await page.setViewportSize({ width: 1400, height: 900 });
await page.evaluate(() => localStorage.setItem('ui.lang', 'en'));
await page.reload();
await page.waitForSelector('.welcome');
await setSave(out.proj);
await page.evaluate(() => window.lex.invoke('project:new', { title: 'Design test' }));
await page.evaluate(async () => {
  const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
  for (let i = 0; i < 150; i++) {
    const hw = Array.from({ length: 3 + (i % 3) }, (_, k) => letters[(i * 5 + k * 11) % letters.length]).join('');
    await window.lex.invoke('entries:save', {
      id: crypto.randomUUID(), headword: hw, sortAs: '', root: '', homonymNo: null, status: 'approved', aiFlag: false,
      fields: { pos: 'n' }, relations: [], footnotes: [], images: [],
      senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [],
        translations: [{ id: crypto.randomUUID(), lang: 'fr', text: `mot numéro ${i}` }, { id: crypto.randomUUID(), lang: 'en', text: `word ${i}` }] }],
    });
  }
  await window.lex.invoke('project:saveFrontMatter', {
    ...(await window.lex.invoke('project:current')).frontMatter, title: 'معجم التصميم', authors: 'فريق الاختبار', isbn: '978-0-306-40615-7',
  });
});
await page.reload();
await page.waitForSelector('.entry-list');

// ── Fonts ─────────────────────────────────────────────────────────────────
await page.keyboard.press('Control+Shift+KeyF');
await page.waitForSelector('.fonts-dialog');
await setOpen([fontFile, woff2]);
await page.click('button:has-text("Import fonts")');
await page.waitForSelector('.err-list li');
assert.equal(await page.locator('.err-list li').count(), 1, 'the WOFF2 file is refused');
assert.match(await page.locator('.err-list li').innerText(), /WOFF2/);
let proj = await current();
assert.ok(proj.fonts.some((f) => f.family === fontFamily && f.embeddable), `${fontFamily} imported`);
await page.click(`.font-list button:has-text("${fontFamily}")`);
await page.waitForSelector('.specimen');
assert.ok(await page.locator('.faces tr').count() >= 1, 'faces table lists the imported face');
// Imported fonts get a coverage check against the sample text (Arabic letters are missing from a Latin font).
await page.waitForSelector('.font-test .warn-box, .font-test .ok');
await page.screenshot({ path: join(shots, 'fonts-dialog.png') });
// Side-by-side comparison with a bundled family, with spacing controls.
await page.selectOption('.font-controls select', { index: 1 });
assert.equal(await page.locator('.specimens.compare .specimen-col').count(), 2, 'two families side by side');
await page.locator('.font-controls input[type=range]').first().fill('2');
assert.equal(await page.locator('.specimens.compare .specimen p').first().evaluate((el) => getComputedStyle(el).lineHeight), `${2 * 28}px`, 'line height applied');
await page.screenshot({ path: join(shots, 'fonts-compare.png') });
await page.click('button:has-text("Use for Latin text")');
await page.waitForFunction((f) => window.lex.invoke('project:current').then((p) => p.layout.fonts.latin === f), fontFamily);
await page.keyboard.press('Escape');
await page.waitForSelector('.fonts-dialog', { state: 'detached' });

// ── Text styles (Layout → Styles) ─────────────────────────────────────────
proj = await current();
await page.evaluate((l) => window.lex.invoke('project:saveLayout', {
  ...l, accent: '#7a1f1f', chapterStyle: 'inverse', styles: { headword: { color: '#7a1f1f', scale: 1.15 } },
}), proj.layout);
await page.reload();
await page.waitForSelector('.entry-list');
await page.keyboard.press('Control+Shift+KeyL');
await page.click('[role=tab]:has-text("Styles")');
await page.waitForSelector('.styles-table');
await page.screenshot({ path: join(shots, 'styles-tab.png') });
await page.keyboard.press('Escape');

// ── PDF & DOCX embed the imported font ────────────────────────────────────
const opts = { format: 'pdf', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: false, cropMarks: false, bleed: 0 };
await setSave(out.pdf);
const pdfRes = await page.evaluate((o) => window.lex.invoke('export:run', o), opts);
assert.ok(pdfRes.pages > 4, 'book PDF has pages');
const pdfText = readFileSync(out.pdf).toString('latin1');
const psName = fontFamily.replace(/\s/g, '');
assert.ok(pdfText.includes(psName), `PDF embeds ${psName}`);
await setSave(out.docx);
await page.evaluate((o) => window.lex.invoke('export:run', { ...o, format: 'docx' }), opts);
const docx = unzipSync(new Uint8Array(readFileSync(out.docx)));
assert.ok(Object.keys(docx).some((k) => /^word\/fonts\/.+\.odttf$/.test(k)), 'DOCX embeds fonts');
assert.ok(strFromU8(docx['word/fontTable.xml']).includes(fontFamily), 'DOCX font table names the imported family');
const styles = strFromU8(docx['word/styles.xml']);
assert.ok(styles.includes('7A1F1F') || styles.includes('7a1f1f'), 'DOCX carries the headword colour');

// ── Interior templates ────────────────────────────────────────────────────
await page.keyboard.press('Control+Shift+KeyT');
await page.waitForSelector('.tpl-grid');
assert.ok(await page.locator('.tpl-card').count() >= 10, 'at least 10 interior templates');
await page.waitForFunction(() => document.querySelectorAll('.tpl-thumb .lx-sheet').length >= 10, null, { timeout: 30000 });
await page.screenshot({ path: join(shots, 'templates.png') });
const before = (await current()).layout;
await page.click('.tpl-card[data-template="pocket"] .tpl-actions .btn');
await page.waitForSelector('.tpl-grid', { state: 'detached' });
const after = (await current()).layout;
assert.notDeepEqual(after, before, 'template changed the layout');
assert.equal(after.page.preset, 'A6', 'pocket template uses A6');
assert.deepEqual(after.numbering, before.numbering, 'numbering kept');
// Save the current layout as a user template.
await page.keyboard.press('Control+Shift+KeyT');
await page.waitForSelector('.tpl-grid');
await page.click('button:has-text("Save current layout")');
await page.fill('.save-as .input', 'قالبي');
await page.keyboard.press('Enter');
await page.waitForSelector('.tpl-card:has-text("قالبي")');
assert.equal((await page.evaluate(() => window.lex.invoke('templates:list', 'interior'))).length, 1);
// Export it to a .lextemplate file, delete it, then import the file back.
const tplFile = join(work, 'qalabi.lextemplate');
await setSave(tplFile);
await page.click('.tpl-card:has-text("قالبي") button[aria-label="Save template to a file"]');
await page.waitForSelector('.modal p.ok');
assert.equal(JSON.parse(readFileSync(tplFile, 'utf8')).format, 'lexicon-studio-template');
await page.evaluate(async () => { for (const u of await window.lex.invoke('templates:list', 'interior')) await window.lex.invoke('templates:delete', u.id); });
await setOpen([tplFile]);
await page.click('button:has-text("Import template…")');
await page.waitForFunction(() => window.lex.invoke('templates:list', 'interior').then((l) => l.length === 1 && l[0].name === 'قالبي'));
await page.waitForSelector('.tpl-card:has-text("قالبي")');
await page.keyboard.press('Escape');
// Back to a large page so the cover is a sensible size.
await page.evaluate(async () => {
  const l = (await window.lex.invoke('project:current')).layout;
  await window.lex.invoke('project:saveLayout', { ...l, page: { ...l.page, preset: 'A4', width: 210, height: 297 } });
});
await page.reload();
await page.waitForSelector('.entry-list');

// ── Cover ─────────────────────────────────────────────────────────────────
await page.keyboard.press('Control+Shift+KeyB');
await page.waitForSelector('.cover-dialog');
assert.ok(await page.locator('.cover-gallery .cover-card').count() >= 10, 'at least 10 cover templates');
await page.locator('.cover-gallery .cover-card').nth(1).click();
await page.click('[role=tab]:has-text("Spine")');
await page.screenshot({ path: join(shots, 'cover-dialog.png') });
await setSave(out.cover);
await page.click('button:has-text("Export cover PDF")');
await page.waitForSelector('span.ok:has-text("Cover exported"), span.err', { timeout: 60000 });
const coverMsg = await page.locator('span.ok:has-text("Cover exported")').innerText();
const cover = (await current()).cover;
const pdf = await PDFDocument.load(readFileSync(out.cover));
assert.equal(pdf.getPageCount(), 1, 'cover is one page');
const { width, height } = pdf.getPage(0).getSize();
const mm = (pt) => pt / 72 * 25.4;
const pages = Number(coverMsg.match(/(\d+) pages/)[1]);
const spine = Number(coverMsg.match(/([\d.]+) mm spine/)[1]);
assert.ok(pages > 4, 'page count taken from the book');
const expectedSpine = Math.max(1, Math.round((Math.ceil(pages / 2) * cover.paperThickness + 0.5) * 10) / 10);
assert.ok(Math.abs(spine - expectedSpine) < 0.11, `spine ${spine} ≈ ${expectedSpine}`);
const edge = 2 * ((cover.bleed ?? 0) + (cover.cropMarks ? 10 : 0));
assert.ok(Math.abs(mm(width) - (2 * 210 + spine + edge)) < 1, `cover width ${mm(width).toFixed(1)} mm`);
assert.ok(Math.abs(mm(height) - (297 + edge)) < 1, `cover height ${mm(height).toFixed(1)} mm`);
console.log(`Cover: ${mm(width).toFixed(1)}×${mm(height).toFixed(1)} mm, ${pages} pages, spine ${spine} mm`);

await app.close();
console.log('E2E design test passed ✔');
