/**
 * Fulfulde / Pular end-to-end test, through the real UI:
 *   - a Pular–French–Arabic dictionary created from the New project dialog;
 *   - typing ɓ ɗ ɲ ŋ ƴ from the physical keyboard with «;» (and a real «;» still works);
 *   - the on-screen Fulfulde keyboard (special letters, capitals), which follows the
 *     field's language and switches back to Arabic in an Arabic field;
 *   - dictionary order and chapters with the Fulfulde letters; search;
 *   - warning when the chosen Latin font lacks the Fulfulde letters;
 *   - the letters reach the printed page (PDF text) in the right order.
 *
 *   npm run build && node tests/e2e/fulfulde.mjs      (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-ff-'));
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

const args = [join(root, 'out/main/index.js'), `--user-data-dir=${join(work, 'userdata')}`];
if (process.getuid?.() === 0) args.push('--no-sandbox');
const app = await electron.launch({ args, env: { ...process.env, ELECTRON_RENDERER_URL: '' } });
await app.evaluate(({ dialog }) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__nextSave });
});
const setSave = (p) => app.evaluate((_e, p) => { globalThis.__nextSave = p; }, p);
const page = await app.firstWindow();
await page.setViewportSize({ width: 1400, height: 900 });
await page.evaluate(() => localStorage.setItem('ui.lang', 'ar'));
await page.reload();
await page.waitForSelector('.welcome');

// ── New Pular–French–Arabic project through the dialog ─────────────────
await setSave(join(work, 'pular.lexproj'));
await page.click('.welcome-actions .btn.primary');
await page.fill('.modal input >> nth=0', 'Saggitorde Pular');
const selects = page.locator('.modal select');
assert.ok((await selects.nth(0).locator('option').allTextContents()).includes('الفولانية (البولار)'), 'Fulfulde is offered');
await selects.nth(0).selectOption('ff');
await selects.nth(1).selectOption('fr');
await selects.nth(2).selectOption('ar');
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.toolbar');

const headword = () => page.inputValue('.headword-input');
const newEntry = async () => {
  await page.keyboard.press(`${mod}+KeyN`);
  await page.waitForFunction(() => document.activeElement?.classList.contains('headword-input'));
};

// ── Physical keyboard: letter + «;» ─────────────────────────────────────
await newEntry();
assert.equal(await page.getAttribute('.headword-input', 'lang'), 'ff');
assert.equal(await page.getAttribute('.headword-input', 'dir'), 'ltr');
await page.keyboard.type('b;ii');
assert.equal(await headword(), 'ɓii', 'b; → ɓ');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'enfant');
await page.fill('.tr-lang:nth-child(2) .tr-list input', 'طفل');

await newEntry();
await page.keyboard.type('n;ald;i');
assert.equal(await headword(), 'ɲalɗi', 'n; → ɲ, d; → ɗ');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'journée');

await newEntry();
await page.keyboard.type('Y;iiy;am');
assert.equal(await headword(), 'Ƴiiƴam', 'capitals too');
await page.keyboard.press(`${mod}+KeyA`);
await page.keyboard.type('y;iiy;am');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'sang');

// In a French field «;» is just a semicolon (keyboard closed).
await page.fill('.tr-lang:nth-child(1) .tr-list input', '');
await page.click('.tr-lang:nth-child(1) .tr-list input');
await page.keyboard.type('sang; b;');
assert.equal(await page.inputValue('.tr-lang:nth-child(1) .tr-list input'), 'sang; b;', 'no conversion outside Fulfulde');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'sang');

// Ctrl+Z undoes the conversion like ordinary typing.
await newEntry();
await page.keyboard.type('n;;');
assert.equal(await headword(), 'ŋ', 'n;; → ŋ');
await page.keyboard.type(';');
assert.equal(await headword(), 'ñ', 'n;;; → ñ');
await page.keyboard.type(';');
assert.equal(await headword(), 'n;', 'and back to a real semicolon');
await page.keyboard.press(`${mod}+KeyZ`);
assert.equal(await headword(), 'ñ', 'undo');
await page.keyboard.press(`${mod}+KeyA`);
await page.keyboard.press('Backspace');

// ── On-screen keyboard ──────────────────────────────────────────────────
await page.keyboard.press(`${mod}+KeyK`);
await page.waitForSelector('.virtual-keyboard');
await page.click('.headword-input');
await page.waitForSelector('.ff-keyboard'); // follows the Fulfulde field
for (const k of ['ŋ', 'a', 'r', 'i']) await page.click(`.ff-keyboard .key:text-is("${k}")`);
assert.equal(await headword(), 'ŋari', 'on-screen keys');
await page.fill('.tr-lang:nth-child(1) .tr-list input', 'beauté');
await page.click('.headword-input');
await page.keyboard.press('Home');
await page.click('.ff-keyboard .key.shift');
await page.click('.ff-keyboard .key:text-is("Ŋ")');
await page.click('.ff-keyboard .key.shift');
await page.keyboard.press('Delete');
assert.equal(await headword(), 'Ŋari', 'capital from the on-screen keyboard');
await page.keyboard.press('Home');
await page.keyboard.press('Shift+ArrowRight');
await page.click('.ff-keyboard .key:text-is("ŋ")');
assert.equal(await headword(), 'ŋari');
// With the Fulfulde keyboard open, «;» works in any field (here the search box).
await page.click('.search input');
await page.keyboard.type('b;');
assert.equal(await page.inputValue('.search input'), 'ɓ');
await page.fill('.search input', '');
await page.waitForTimeout(300);
await page.screenshot({ path: join(shots, 'fulfulde-keyboard.png') });

// An Arabic field brings back the Arabic keys.
await page.click('.entry-row:has-text("ɓii")');
await page.click('.tr-lang:nth-child(2) .tr-list input');
await page.waitForSelector('.arabic-keyboard');
await page.click('.headword-input');
await page.waitForSelector('.ff-keyboard');
await page.keyboard.press(`${mod}+KeyK`);

// ── More words, order and chapters ──────────────────────────────────────
await page.evaluate(async () => {
  const mk = (headword, fr) => ({
    id: crypto.randomUUID(), headword, sortAs: '', root: '', homonymNo: null, status: 'draft', aiFlag: false,
    fields: {}, relations: [], footnotes: [], images: [],
    senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [], translations: [{ id: crypto.randomUUID(), lang: 'fr', text: fr }] }],
  });
  for (const [w, fr] of [['baaba', 'père'], ['nder', 'dans'], ['yaa', 'aller'], ['ɗemngal', 'langue'], ['duuɓi', 'années'], ['ñaamde', 'manger']]) {
    await window.lex.invoke('entries:save', mk(w, fr));
  }
});
await page.reload();
await page.waitForSelector('.entry-list .entry-row');
await page.waitForTimeout(300);
const listOrder = () => page.$$eval('.entry-row .hw', (els) => els.map((e) => e.firstChild.textContent));
assert.deepEqual(await listOrder(), ['baaba', 'ɓii', 'duuɓi', 'ɗemngal', 'nder', 'ñaamde', 'ɲalɗi', 'ŋari', 'yaa', 'ƴiiƴam'],
  'Fulfulde order: ɓ after b, ɗ after d, ɲ (= ñ: ñaamde < ɲalɗi) and ŋ after n, ƴ after y');
assert.deepEqual(await page.$$eval('.chapter-row span', (els) => els.map((e) => e.textContent)),
  ['B', 'Ɓ', 'D', 'Ɗ', 'N', 'Ɲ', 'Ŋ', 'Y', 'Ƴ']);

await page.fill('.search input', 'ɗemngal');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['ɗemngal']);
await page.fill('.search input', 'langue');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['ɗemngal'], 'search by translation');
await page.fill('.search input', '');
await page.waitForTimeout(400);
await page.click('.entry-row:has-text("ɗemngal")');
await page.waitForTimeout(800);
await page.screenshot({ path: join(shots, 'fulfulde-dictionary.png') });

// ── Font warning ────────────────────────────────────────────────────────
await page.click('.menubar .menu-title:has-text("الكتاب")');
await page.click('.menu-item:has-text("إعداد الصفحة")');
await page.waitForSelector('.modal');
await page.click('.modal [role=tab]:has-text("الخط والنص")');
const latinSelect = page.locator('.modal label.field:has-text("الخط اللاتيني") select');
assert.equal(await page.locator('.hint.warn').count(), 0, 'Noto Serif has every letter');
await latinSelect.selectOption('Amiri');
await page.waitForSelector('.hint.warn');
assert.match(await page.textContent('.hint.warn'), /ɓ ɗ ŋ ɲ ƴ/);
await latinSelect.selectOption('Noto Serif');
assert.equal(await page.locator('.hint.warn').count(), 0);
await page.keyboard.press('Escape');

// ── The letters reach the PDF ───────────────────────────────────────────
const pdf = join(work, 'pular.pdf');
await setSave(pdf);
const r = await page.evaluate(() => window.lex.invoke('export:run',
  { format: 'pdf', chapters: [], approvedOnly: false, includeFrontMatter: false, includeIndexes: false, cropMarks: false, bleed: 0 }));
assert.ok(r && r.pages >= 1, 'PDF exported');
{
  const bytes = readFileSync(pdf);
  const fonts = [...bytes.toString('latin1').matchAll(/\/BaseFont\s*\/([A-Za-z0-9+_-]+)/g)].map((m) => m[1]);
  assert.ok(fonts.some((f) => /NotoSerif/i.test(f)), `Noto Serif embedded (${[...new Set(fonts)].join(', ')})`);
  const strays = fonts.filter((f) => !/NotoSerif|Amiri/i.test(f));
  assert.deepEqual(strays, [], 'no letter falls back to a system font');
  // Characters the PDF's text layer can produce: the ToUnicode maps of its fonts (single codes and ranges).
  const cmaps = [...bytes.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map((m) => {
    try { return inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { return ''; }
  }).filter((t) => t.includes('begincmap'));
  const chars = new Set();
  for (const t of cmaps) {
    for (const [, body] of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, u] of body.matchAll(/<[0-9A-Fa-f]+>\s*<([0-9A-Fa-f]{4})>/g)) chars.add(parseInt(u, 16));
    }
    for (const [, body] of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const [, lo, hi, u] of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]{4})>/g)) {
        for (let i = 0; i <= parseInt(hi, 16) - parseInt(lo, 16); i++) chars.add(parseInt(u, 16) + i);
      }
    }
  }
  for (const ch of 'ɓɗɲŋƴƁƊƝŊƳ') assert.ok(chars.has(ch.codePointAt(0)), `${ch} is in the PDF text`);
  console.log(`PDF: ${bytes.length} bytes, fonts ${[...new Set(fonts)].join(', ')}`);
}

await app.close();
console.log('Fulfulde project, «;» typing, on-screen keyboard, order & chapters, search, font warning, PDF: OK');
console.log('E2E Fulfulde test passed ✔');
