/**
 * Phase 4 end-to-end test: import and bulk editing through the real UI.
 *   - Excel: mapping guessed from the headers, preview with row-numbered
 *     problems, duplicates merged, import = one undo step (undo + redo);
 *   - Word: paragraphs with bold headwords; tables;
 *   - CSV in Windows-1256;
 *   - find & replace (diacritics-insensitive) and "edit a field", both undoable;
 *   - export to Excel / CSV and re-import of the exported file (round trip).
 *
 *   npm run build && node tests/e2e/import.mjs      (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const fx = (n) => join(root, 'tests/fixtures/import', n);
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-import-'));

const args = [join(root, 'out/main/index.js'), `--user-data-dir=${join(work, 'userdata')}`];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const app = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });
await app.evaluate(({ dialog }) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__nextSave });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__nextOpen] });
});
const setSave = (p) => app.evaluate((_e, p) => { globalThis.__nextSave = p; }, p);
const setOpen = (p) => app.evaluate((_e, p) => { globalThis.__nextOpen = p; }, p);
const page = await app.firstWindow();
await page.setViewportSize({ width: 1400, height: 900 });
await page.evaluate(() => localStorage.setItem('ui.lang', 'ar'));
await page.reload();
await page.waitForSelector('.welcome');
await setSave(join(work, 'import.lexproj'));
await page.evaluate(() => window.lex.invoke('project:new', { title: 'اختبار الاستيراد' }));
await page.reload();
await page.waitForSelector('.entry-list');
const list = () => page.evaluate(() => window.lex.invoke('entries:list'));
// One existing entry, to be found as a duplicate.
await page.evaluate(() => window.lex.invoke('entries:save', {
  id: crypto.randomUUID(), headword: 'دَرَسَ', sortAs: '', root: 'د ر س', homonymNo: null, status: 'approved', aiFlag: false,
  fields: {}, relations: [], footnotes: [], images: [],
  senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [], translations: [{ id: crypto.randomUUID(), lang: 'fr', text: 'apprendre' }] }],
}));
await page.evaluate(() => window.lex.invoke('entries:list')); // warm
await page.reload();
await page.waitForSelector('.entry-list');

const nextBtn = 'footer .btn.primary';
async function openImport(file) {
  await page.keyboard.press('Control+KeyI');
  await page.waitForSelector('.steps');
  await setOpen(file);
  await page.click('.import-source .btn.primary');
  await page.waitForSelector('.grid-preview');
}

// ── Excel ─────────────────────────────────────────────────────────────────
await openImport(fx('dictionary.xlsx'));
assert.equal(await page.locator('.import-source select').count(), 1, 'sheet picker for a 2-sheet workbook');
assert.ok(await page.locator('.import-source input[type=checkbox]').isChecked(), 'header row detected');
await page.screenshot({ path: join(shots, 'import-source.png') });
await page.click(nextBtn);
await page.waitForSelector('.map-table');
const mapped = await page.$$eval('.map-table select', (s) => s.map((x) => x.value));
assert.deepEqual(mapped, ['headword', 'root', 'field:pos', 'tr:fr', 'tr:en', 'ex:ar', 'ex:fr', 'footnote']);
await page.screenshot({ path: join(shots, 'import-columns.png') });
await page.click(nextBtn);
await page.waitForSelector('.import-preview');
const issues = await page.$$eval('.import-issues li', (l) => l.map((x) => x.textContent));
assert.ok(issues.some((x) => x.includes('9') && x.includes('بلا كلمة')), 'row 9 without headword reported');
assert.ok(issues.some((x) => x.includes('موجود في المعجم')), 'existing entry reported');
assert.equal(await page.locator('.draft-list li').count(), 5);
await page.screenshot({ path: join(shots, 'import-preview.png') });
await page.click(nextBtn); // import with "merge"
await page.waitForSelector('.import-done');
await page.keyboard.press('Escape');
let entries = await list();
assert.equal(entries.length, 5, 'four new entries + the merged existing one');
const kitab = entries.find((e) => e.headword === 'كِتَاب');
const kdoc = await page.evaluate((id) => window.lex.invoke('entries:get', id), kitab.id);
assert.equal(kdoc.senses.length, 3, 'continuation row and in-file duplicate merged as senses');
assert.equal(kdoc.fields.pos, 'noun', '«اسم» → noun');
assert.equal(kdoc.footnotes[0].text, 'جمعه كُتُب');
assert.deepEqual(kdoc.senses[0].examples[0].texts, { ar: 'قرأتُ الكتاب', fr: "J'ai lu le livre" });
const proj = await page.evaluate(() => window.lex.invoke('project:current'));
assert.ok(proj.settings.languages.some((l) => l.code === 'en' && l.role === 'target'), 'English added as target language');
assert.ok(proj.fields.find((f) => f.key === 'pos').options.includes('عدد'), 'unknown option added');
const darasa = entries.find((e) => e.headword === 'دَرَسَ');
const ddoc = await page.evaluate((id) => window.lex.invoke('entries:get', id), darasa.id);
assert.deepEqual(ddoc.senses.map((s) => s.translations.find((t) => t.lang === 'fr').text), ['apprendre', 'étudier'], 'merged into existing');
// Undo the whole import in one step, then redo it.
await page.click('.entry-list');
await page.keyboard.press('Control+KeyZ');
await page.waitForFunction(() => window.lex.invoke('entries:list').then((l) => l.length === 1));
const back = await page.evaluate((id) => window.lex.invoke('entries:get', id), darasa.id);
assert.equal(back.senses.length, 1, 'undo restored the existing entry');
await page.keyboard.press('Control+Shift+KeyZ');
await page.waitForFunction(() => window.lex.invoke('entries:list').then((l) => l.length === 5));

// ── Word: bold headwords, then tables ─────────────────────────────────────
await openImport(fx('dictionary-bold.docx'));
assert.equal(await page.locator('.seg [aria-checked=true]').innerText(), 'الكلمة العريضة');
await page.click(nextBtn);
await page.waitForSelector('.map-table');
await page.click(nextBtn);
await page.waitForSelector('.import-preview');
assert.equal(await page.locator('.draft-list li').count(), 4);
await page.click(nextBtn);
await page.waitForSelector('.import-done');
await page.keyboard.press('Escape');
await openImport(fx('dictionary-table.docx'));
await page.click(nextBtn);
await page.click(nextBtn);
await page.waitForSelector('.import-preview');
await page.click(nextBtn);
await page.waitForSelector('.import-done');
await page.keyboard.press('Escape');
// ── CSV in Windows-1256 ───────────────────────────────────────────────────
await openImport(fx('cp1256-tab.txt'));
assert.match(await page.locator('.file-badge').innerText(), /windows-1256/);
await page.click(nextBtn);
await page.click(nextBtn);
await page.waitForSelector('.import-preview');
await page.click(nextBtn);
await page.waitForSelector('.import-done');
await page.keyboard.press('Escape');
entries = await list();
// «باب» and «بيت» from the CSV are the undiacritized «بَاب» and «بَيْت» of the Word file: merged.
assert.equal(entries.length, 5 + 4 + 3);
const bayt = entries.find((e) => e.headword === 'بَيْت');
const bdoc = await page.evaluate((id) => window.lex.invoke('entries:get', id), bayt.id);
assert.ok(bdoc.senses.some((s) => s.translations.some((t) => t.text === 'maison, élève')), 'Windows-1256 accents decoded, merged into بَيْت');

// ── Find & replace ────────────────────────────────────────────────────────
await page.keyboard.press('Control+Alt+KeyF');
await page.waitForSelector('.bulk');
await page.fill('.bulk input >> nth=0', 'كتاب');
await page.fill('.bulk input >> nth=1', 'سِفْر');
await page.locator('.bulk .chip', { hasText: 'الأمثلة' }).click(); // examples off… then on again below
await page.locator('.bulk .chip', { hasText: 'الأمثلة' }).click();
await page.click('footer button:has-text("معاينة")');
await page.waitForSelector('.bulk-preview');
const found = await page.locator('.bulk-preview p').first().innerText();
assert.match(found, /تطابق/);
await page.screenshot({ path: join(shots, 'bulk-replace.png') });
await page.click('footer .btn.primary');
await page.waitForSelector('footer .ok');
let k2 = await page.evaluate((id) => window.lex.invoke('entries:get', id), kitab.id);
assert.equal(k2.headword, 'سِفْر', 'diacritics-insensitive headword replace');
assert.equal(k2.senses[0].examples[0].texts.ar, 'قرأتُ السِفْر', 'replace inside example (al- kept)');
await page.keyboard.press('Escape');
await page.click('.entry-list');
await page.keyboard.press('Control+KeyZ');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.headword === 'كِتَاب'), kitab.id);

// ── Edit a field in many entries ──────────────────────────────────────────
await page.keyboard.press('Control+Shift+KeyE');
await page.waitForSelector('.bulk');
await page.selectOption('.bulk select >> nth=0', 'status');
await page.selectOption('.bulk label:has-text("القيمة") select', 'approved');
await page.click('footer button:has-text("معاينة")');
await page.waitForSelector('.bulk-preview');
await page.click('footer .btn.primary');
await page.waitForSelector('footer .ok');
entries = await list();
assert.ok(entries.every((e) => e.status === 'approved'), 'status set on every entry');
await page.keyboard.press('Escape');

// ── Export to Excel / CSV and re-import (round trip) ─────────────────────
const xlsx = join(work, 'export.xlsx');
await setSave(xlsx);
const xr = await page.evaluate(() => window.lex.invoke('export:run', { format: 'xlsx', chapters: [], approvedOnly: false, includeFrontMatter: false, includeIndexes: false, cropMarks: false, bleed: 0 }));
assert.ok(xr && existsSync(xlsx), 'xlsx exported');
const csv = join(work, 'export.csv');
await setSave(csv);
await page.evaluate(() => window.lex.invoke('export:run', { format: 'csv', chapters: [], approvedOnly: false, includeFrontMatter: false, includeIndexes: false, cropMarks: false, bleed: 0 }));
assert.ok(readFileSync(csv, 'utf8').includes('كِتَاب'), 'csv exported');
const epub = join(work, 'book.epub');
await setSave(epub);
const er = await page.evaluate(() => window.lex.invoke('export:run', { format: 'epub', chapters: [], approvedOnly: false, includeFrontMatter: true, includeIndexes: true, cropMarks: false, bleed: 0 }));
assert.ok(er && readFileSync(epub).subarray(30, 58).toString() === 'mimetypeapplication/epub+zip', 'epub with stored mimetype first');

// New project, re-import the exported workbook: same entries come back.
const before = (await list()).length;
const exported = await page.evaluate(async () => {
  const l = await window.lex.invoke('entries:list');
  return (await window.lex.invoke('entries:loadAll', null)).map((d) => ({ h: d.headword, s: d.senses.length, tr: d.senses.flatMap((s) => s.translations.map((t) => `${t.lang}:${t.text}`)).filter((x) => !x.endsWith(':')).sort().join('|'), n: l.length }));
});
await setSave(join(work, 'roundtrip.lexproj'));
await page.evaluate(() => window.lex.invoke('project:new', { title: 'إعادة الاستيراد' }));
await page.reload();
await page.waitForSelector('.entry-list');
await openImport(xlsx);
await page.click(nextBtn);
await page.waitForSelector('.map-table');
await page.click(nextBtn);
await page.waitForSelector('.import-preview');
await page.click(nextBtn);
await page.waitForSelector('.import-done');
await page.keyboard.press('Escape');
const again = await page.evaluate(async () => (await window.lex.invoke('entries:loadAll', null)).map((d) => ({ h: d.headword, s: d.senses.length, tr: d.senses.flatMap((s) => s.translations.map((t) => `${t.lang}:${t.text}`)).filter((x) => !x.endsWith(':')).sort().join('|') })));
assert.equal(again.length, before, 'same number of entries after round trip');
for (const e of exported) {
  const a = again.find((x) => x.h === e.h && x.tr === e.tr);
  assert.ok(a, `round trip kept ${e.h}`);
  assert.equal(a.s, e.s);
}

await app.close();
console.log(`Imported ${before} entries from xlsx/docx/csv; bulk edits undone/redone; xlsx/csv/epub exported; round trip OK`);
console.log('E2E import test passed ✔');
