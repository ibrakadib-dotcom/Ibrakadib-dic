/**
 * End-to-end smoke test: launches the built app, creates a project through
 * the UI, types entries, checks dictionary order, undo, search, the quality
 * report and UI language switching, and saves screenshots.
 *
 *   npm run build && node tests/e2e/smoke.mjs        (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-e2e-'));
const projectPath = join(work, 'test.lexproj');

const args = [join(root, 'out/main/index.js'), `--user-data-dir=${join(work, 'userdata')}`];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const app = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });

// Replace the native save dialog (cannot be driven by Playwright).
await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, projectPath);

const page = await app.firstWindow();
await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('ui.lang', 'ar'); });
await page.reload();
await page.waitForSelector('.welcome');
assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
await page.screenshot({ path: join(shots, '01-welcome-ar.png') });

// New project through the UI
await page.click('.welcome-actions .btn.primary');
await page.fill('.modal input >> nth=0', 'معجم تجريبي');
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.toolbar');

const words = [
  { hw: 'كِتَاب', fr: 'livre', en: 'book', root: 'ك ت ب' },
  { hw: 'الشَّمْس', fr: 'soleil', en: 'sun', root: 'ش م س' },
  { hw: 'أَمْر', fr: 'ordre', en: 'order', root: 'أ م ر' },
  { hw: 'مَكْتَبَة', fr: 'bibliothèque', en: 'library', root: 'ك ت ب' },
  { hw: 'بَاب', fr: 'porte', en: 'door', root: 'ب و ب' },
  { hw: 'إِسْلَام', fr: 'islam', en: 'Islam', root: 'س ل م' },
  { hw: 'سُؤَال', fr: 'question', en: 'question', root: 'س أ ل' },
  { hw: 'مُسْتَشْفَى', fr: 'hôpital', en: 'hospital', root: 'ش ف ي' },
];

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
for (const w of words) {
  await page.keyboard.press(`${mod}+KeyN`);
  await page.waitForFunction(() => document.activeElement?.classList.contains('headword-input'));
  await page.keyboard.type(w.hw);
  await page.fill('.field-grid .field:first-child input', w.root);
  await page.fill('.tr-lang:nth-child(1) .tr-list input', w.fr);
  await page.fill('.tr-lang:nth-child(2) .tr-list input', w.en);
}
await page.waitForTimeout(900); // autosave

const listOrder = async () => page.$$eval('.entry-row .hw', (els) => els.map((e) => e.firstChild.textContent));
// إسلام (ا س…) precedes أمر (ا م…); مستشفى (م س…) precedes مكتبة (م ك…)
const expected = ['إِسْلَام', 'أَمْر', 'بَاب', 'سُؤَال', 'الشَّمْس', 'كِتَاب', 'مُسْتَشْفَى', 'مَكْتَبَة'];
assert.deepEqual(await listOrder(), expected, 'Arabic alphabetical order (article ignored)');
const chapters = await page.$$eval('.chapter-row span', (els) => els.map((e) => e.textContent));
assert.deepEqual(chapters, ['أ', 'ب', 'س', 'ش', 'ك', 'م']);

// Second sense + example + relation on «كتاب»
await page.click('.entry-row:has-text("كِتَاب")');
await page.waitForTimeout(200);
await page.click('.senses > .btn.add');
await page.fill('.sense >> nth=1 >> .tr-lang:nth-child(1) .tr-list input', 'lettre');
await page.click('.sense >> nth=0 >> .examples .btn.add');
await page.fill('.sense >> nth=0 >> .example .row:nth-child(1) textarea', 'قَرَأْتُ كِتَابًا مُفِيدًا');
await page.fill('.sense >> nth=0 >> .example .row:nth-child(2) textarea', "J'ai lu un livre utile.");
await page.click('text=إضافة علاقة');
await page.fill('.relation .autocomplete input', 'مكتب');
await page.waitForSelector('.ac-list li');
await page.click('.ac-list li');
await page.click('.status-btn.st-approved');
await page.waitForTimeout(900);
await page.screenshot({ path: join(shots, '02-editor-ar.png') });

// Search ignores diacritics and hamza
await page.fill('.search input', 'اسلام');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['إِسْلَام']);
await page.fill('.search input', 'hopital');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['مُسْتَشْفَى']);
await page.fill('.search input', '');
await page.waitForTimeout(400);

// Root order
await page.selectOption('.toolbar > select:last-of-type', 'root');
await page.waitForTimeout(600);
const rootOrder = await listOrder();
assert.deepEqual(rootOrder.slice(0, 2), ['أَمْر', 'بَاب'], 'hamzated root first, then ب و ب');
assert.ok(rootOrder.indexOf('كِتَاب') + 1 === rootOrder.indexOf('مَكْتَبَة'), 'same root grouped');
await page.screenshot({ path: join(shots, '03-root-order.png') });
await page.selectOption('.toolbar > select:last-of-type', 'alphabetical');
await page.waitForTimeout(500);

// Delete + undo
await page.click('.entry-row:has-text("بَاب")');
await page.waitForTimeout(200);
page.once('dialog', (d) => d.accept());
await page.keyboard.press(`${mod}+Shift+Backspace`);
await page.waitForTimeout(500);
assert.ok(!(await listOrder()).includes('بَاب'), 'deleted');
await page.click('.toolbar .icon-btn >> nth=0'); // undo
await page.waitForTimeout(500);
assert.ok((await listOrder()).includes('بَاب'), 'restored by undo');

// Quality report: add a duplicate and a broken reference
await page.keyboard.press(`${mod}+KeyN`);
await page.keyboard.type('باب');
await page.waitForTimeout(900);
await page.keyboard.press('F7');
await page.waitForSelector('.issue-group');
const issueKinds = await page.$$eval('.issue-group h3', (els) => els.map((e) => e.textContent));
assert.ok(issueKinds.some((k) => k.includes('مدخل مكرر')), 'duplicate detected');
await page.screenshot({ path: join(shots, '04-quality.png') });
await page.keyboard.press('Escape');

// Arabic keyboard inserts at caret
await page.click('.entry-row:has-text("أَمْر")');
await page.keyboard.press(`${mod}+KeyK`);
await page.waitForSelector('.arabic-keyboard');
await page.click('.headword-input');
await page.keyboard.press('End');
await page.click('.arabic-keyboard .key.mark >> nth=1'); // tanwin fath
const hw = await page.inputValue('.headword-input');
assert.equal(hw, 'أَمْرً');
await page.screenshot({ path: join(shots, '05-keyboard.png') });
await page.keyboard.press(`${mod}+KeyK`);

// French UI flips direction, dark mode
await page.click('.lang-switch button:has-text("Fr")');
assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
await page.click('.entry-row:has-text("كِتَاب")');
await page.waitForTimeout(300);
await page.screenshot({ path: join(shots, '06-editor-fr.png') });
await page.keyboard.press(`${mod}+Shift+KeyD`);
await page.click('.lang-switch button:has-text("En")');
await page.waitForTimeout(200);
await page.screenshot({ path: join(shots, '07-dark-en.png') });

// Edits typed just before closing the window are saved (no autosave pause).
await page.click('.entry-row:has-text("سُؤَال")');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'demande');
// Persistence: reopen the file
const before = await listOrder();
// Same path as the title-bar close button.
const closed = app.waitForEvent('close');
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
await closed;
const app2 = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });
const page2 = await app2.firstWindow();
await page2.waitForSelector('.recent button');
await page2.click('.recent button');
await page2.waitForSelector('.entry-row');
const after = await page2.$$eval('.entry-row .hw', (els) => els.map((e) => e.firstChild.textContent));
assert.deepEqual(after, before, 'entries persisted');
await page2.click('.entry-row:has-text("سُؤَال")');
await page2.waitForTimeout(300);
assert.equal(await page2.inputValue('.tr-lang:nth-child(1) .tr-list input'), 'demande', 'last edit saved on close');

// Bulk: 5,000 entries through IPC, then measure list reload
await page2.evaluate(async () => {
  const letters = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي';
  const rnd = (n) => Array.from({ length: n }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  for (let i = 0; i < 5000; i++) {
    const id = crypto.randomUUID();
    await window.lex.invoke('entries:save', {
      id, headword: rnd(3 + (i % 5)), sortAs: '', root: '', homonymNo: null, status: 'draft', aiFlag: false, fields: {},
      senses: [{ id: crypto.randomUUID(), definition: '', translations: [{ id: crypto.randomUUID(), lang: 'fr', text: `mot ${i}` }], examples: [], fields: {} }],
      relations: [], footnotes: [],
    });
  }
});
const t0 = Date.now();
const n = await page2.evaluate(async () => (await window.lex.invoke('entries:list')).length);
const listMs = Date.now() - t0;
const t1 = Date.now();
await page2.evaluate(async () => window.lex.invoke('entries:search', { text: 'مو', scope: 'all', status: 'all' }));
const searchMs = Date.now() - t1;
console.log(`entries: ${n}, list: ${listMs} ms, search: ${searchMs} ms`);
assert.ok(n > 5000);
await page2.keyboard.press('F8');
await page2.waitForSelector('.chapter-bars');
await page2.screenshot({ path: join(shots, '08-stats.png') });
await app2.close();
console.log('E2E smoke test passed ✔');
