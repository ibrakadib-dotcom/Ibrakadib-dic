/**
 * Phase 5 end-to-end test, through the real UI. The model is replaced by an
 * offline stand-in (globalThis.__lexAiMock) that answers exactly like a real one.
 *   - AI settings: key saved (never returned to the UI); missing key reported;
 *   - AI panel: translate / diacritize proposals reviewed and accepted, ✦ flag, "Reviewed";
 *   - batch: examples over all entries, review queue, accept = one undo step;
 *   - entry history and restore; recycle bin;
 *   - backups: named backup, restore (current state backed up first);
 *   - share & merge: a copy edited by "another editor", conflicts decided, undo;
 *   - statistics.
 *
 *   npm run build && node tests/e2e/pro.mjs      (Linux CI: xvfb-run node …)
 */
import { _electron as electron } from 'playwright';
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const shots = join(root, 'tests/e2e/screenshots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'lex-pro-'));
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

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

const main = join(work, 'main.lexproj');
await setSave(main);
await page.evaluate(() => window.lex.invoke('project:new', { title: 'معجم المحترف' }));
const entry = (headword, fr, extra = {}) => ({
  id: crypto.randomUUID(), headword, sortAs: '', root: '', homonymNo: null, status: 'draft', aiFlag: false,
  fields: {}, relations: [], footnotes: [], images: [],
  senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [], translations: [{ id: crypto.randomUUID(), lang: 'fr', text: fr }] }],
  ...extra,
});
const ids = await page.evaluate(async (docs) => {
  const out = [];
  for (const d of docs) out.push((await window.lex.invoke('entries:save', d)).id);
  return out;
}, [entry('كِتَاب', 'livre'), entry('قلم', ''), entry('باب', 'porte'), entry('بَيْت', 'maison')]);
await page.reload();
await page.waitForSelector('.entry-list');
const get = (id) => page.evaluate((id) => window.lex.invoke('entries:get', id), id);
const list = () => page.evaluate(() => window.lex.invoke('entries:list'));

// ── AI settings ─────────────────────────────────────────────────────────
const noKey = await page.evaluate((id) => window.lex.invoke('entries:get', id).then((d) => window.lex.invoke('ai:run', 'translate', d, {})), ids[1]);
assert.equal(noKey.code, 'noKey', 'without a key the AI reports it');
await page.click('.menubar .menu-title:has-text("أدوات")');
await page.click('.menu-item:has-text("إعدادات الذكاء الاصطناعي")');
await page.waitForSelector('.ai-settings');
await page.fill('.ai-settings input[type=password]', 'sk-ant-test-key');
await page.screenshot({ path: join(shots, 'ai-settings.png') });
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.ai-settings', { state: 'detached' });
const s = await page.evaluate(() => window.lex.invoke('ai:settings'));
assert.equal(s.hasKey.claude, true, 'key saved');
assert.equal(s.models.claude, 'claude-opus-5-5', 'default model');
assert.ok(!JSON.stringify(s).includes('sk-ant-test-key'), 'the key never comes back to the UI');

await app.evaluate(() => { globalThis.__lexAiMock = true; });

// ── AI panel on one entry ───────────────────────────────────────────────
await page.click('.entry-row:has-text("قلم")');
await page.click('.ai-toggle');
await page.click('.ai-tasks [data-task="translate"]');
await page.waitForSelector('.ai-result .change-list li');
assert.equal(await page.inputValue('.ai-result .change-list input.after'), 'fr:قلم');
await page.fill('.ai-result .change-list input.after', 'crayon, stylo');
await page.screenshot({ path: join(shots, 'ai-panel.png') });
await page.click('.ai-result .btn.primary');
await page.waitForSelector('.ai-flag-note');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.aiFlag && d.senses[0].translations[0].text === 'crayon, stylo'), ids[1]);
// Diacritics: letters must not change.
await page.click('.ai-tasks [data-task="diacritize"]');
await page.waitForSelector('.ai-result .change-list li');
await page.click('.ai-result .btn.primary');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.headword !== 'قلم' && d.headword.replace(/[ً-ْ]/g, '') === 'قلم'), ids[1]);
// The AI filter lists it; "Reviewed" clears the flag.
await page.selectOption('.toolbar select >> nth=1', 'ai');
await page.waitForFunction(() => document.querySelectorAll('.entry-row').length === 1);
await page.selectOption('.toolbar select >> nth=1', 'all');
await page.click('.ai-flag-note .btn');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => !d.aiFlag), ids[1]);

// ── Batch over all entries + review queue ───────────────────────────────
await page.keyboard.press('F9');
await page.waitForSelector('.ai-batch');
await page.selectOption('.ai-batch select', 'examples');
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.ai-progress .ok');
const prog = await page.locator('.ai-progress').innerText();
assert.match(prog, /4 \/ 4/, `batch progress: ${prog}`);
await page.click('.ai-progress .ok .btn');
await page.waitForSelector('.queue-item');
assert.equal(await page.locator('.queue-item').count(), 4, 'one suggestion per entry');
await page.screenshot({ path: join(shots, 'ai-review.png') });
// Reject the first, accept the rest at once.
await page.click('.queue-item >> nth=0 >> button:has-text("رفض")');
await page.waitForFunction(() => document.querySelectorAll('.queue-item').length === 3);
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.ai-queue .muted');
await page.keyboard.press('Escape');
const withEx = async () => (await Promise.all(ids.map(get))).filter((d) => d.senses[0].examples.length).length;
assert.equal(await withEx(), 3, 'three accepted');
await page.keyboard.press(`${mod}+KeyZ`);
await page.waitForFunction(async (ids) => (await Promise.all(ids.map((id) => window.lex.invoke('entries:get', id)))).every((d) => !d.senses[0].examples.length), ids);
await page.keyboard.press(`${mod}+Shift+KeyZ`);
await page.waitForFunction(async (ids) => (await Promise.all(ids.map((id) => window.lex.invoke('entries:get', id)))).filter((d) => d.senses[0].examples.length).length === 3, ids);

// ── History & recycle bin ───────────────────────────────────────────────
await page.click('.entry-row:has-text("بَيْت")');
await page.fill('.sense >> nth=0 >> input[lang=fr]', 'demeure');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.senses[0].translations[0].text === 'demeure'), ids[3]);
await page.keyboard.press(`${mod}+Shift+KeyH`);
await page.waitForSelector('.versions li');
assert.ok(await page.locator('.versions li').count() >= 3, 'versions listed');
await page.click('.versions li >> nth=-1 >> button'); // the first version
await page.screenshot({ path: join(shots, 'history.png') });
await page.click('.modal-foot .btn.primary');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.senses[0].translations[0].text === 'maison'), ids[3]);
await page.click('.entry-row:has-text("باب")');
page.once('dialog', (d) => d.accept());
await page.keyboard.press(`${mod}+Shift+Backspace`);
await page.waitForFunction(() => window.lex.invoke('entries:list').then((l) => l.length === 3));
await page.keyboard.press(`${mod}+Shift+KeyH`);
await page.click('[role=tab]:has-text("المحذوفات")');
await page.click('.deleted-list button');
await page.waitForFunction(() => window.lex.invoke('entries:list').then((l) => l.length === 4));

// ── Backups ─────────────────────────────────────────────────────────────
await page.click('.menubar .menu-title:has-text("ملف")');
await page.click('.menu-item:has-text("النسخ الاحتياطية")');
await page.waitForSelector('table.backups');
await page.fill('.modal input.input', 'قبل التجربة');
await page.click('.modal .btn.primary:has-text("نسخة الآن")');
await page.waitForSelector('table.backups td:has-text("قبل التجربة")');
await page.keyboard.press('Escape');
await page.click('.entry-row:has-text("كِتَاب")');
await page.fill('.headword-input', 'كِتَابٌ');
await page.waitForFunction((id) => window.lex.invoke('entries:get', id).then((d) => d.headword === 'كِتَابٌ'), ids[0]);
await page.click('.menubar .menu-title:has-text("ملف")');
await page.click('.menu-item:has-text("النسخ الاحتياطية")');
await page.click('table.backups tr:has-text("قبل التجربة") button');
await page.screenshot({ path: join(shots, 'backups.png') });
await page.click('table.backups tr:has-text("قبل التجربة") .btn.primary');
await page.waitForSelector('table.backups', { state: 'detached' });
assert.equal((await get(ids[0])).headword, 'كِتَاب', 'backup restored');
const backups = await page.evaluate(() => window.lex.invoke('backup:list'));
assert.ok(backups.some((b) => b.label === 'before restore'), 'the replaced state was backed up first');

// ── Share & merge ───────────────────────────────────────────────────────
const copy = join(work, 'copy.lexproj');
await setSave(copy);
page.once('dialog', (d) => d.dismiss());
await page.click('.menubar .menu-title:has-text("ملف")');
await page.click('.menu-item:has-text("حفظ نسخة لمحرر آخر")');
for (let i = 0; i < 50 && !existsSync(copy); i++) await page.waitForTimeout(100);
assert.ok(existsSync(copy), 'copy written');
await new Promise((r) => setTimeout(r, 1100)); // later timestamps than the share
// The other editor: edits كتاب and بيت, adds نجم, deletes باب.
await page.evaluate(async ({ copy, ids }) => {
  await window.lex.invoke('project:open', copy);
  const k = await window.lex.invoke('entries:get', ids[0]);
  k.senses[0].translations[0].text = 'livre, ouvrage';
  await window.lex.invoke('entries:save', k);
  const b = await window.lex.invoke('entries:get', ids[3]);
  b.senses[0].translations[0].text = 'foyer';
  await window.lex.invoke('entries:save', b);
  await window.lex.invoke('entries:delete', ids[2]);
  await window.lex.invoke('entries:save', {
    id: crypto.randomUUID(), headword: 'نَجْم', sortAs: '', root: '', homonymNo: null, status: 'draft', aiFlag: false, fields: {}, relations: [], footnotes: [], images: [],
    senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [], translations: [{ id: crypto.randomUUID(), lang: 'fr', text: 'étoile' }] }],
  });
}, { copy, ids });
await page.evaluate((p) => window.lex.invoke('project:open', p), main);
// Meanwhile we edited بيت too → conflict.
await page.evaluate(async (id) => { const b = await window.lex.invoke('entries:get', id); b.senses[0].translations[0].text = 'logis'; await window.lex.invoke('entries:save', b); }, ids[3]);
await page.reload();
await page.waitForSelector('.entry-list');
await page.click('.menubar .menu-title:has-text("ملف")');
await page.click('.menu-item:has-text("دمج عمل من نسخة أخرى")');
await setOpen(copy);
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.merge-group');
const kinds = await page.$$eval('.merge-group', (els) => els.map((e) => e.className.replace('merge-group k-', '')));
assert.deepEqual(kinds.sort(), ['added', 'conflict', 'deleted', 'updated'], `merge groups: ${kinds}`);
await page.selectOption('.merge-group.k-conflict select', 'theirs');
await page.screenshot({ path: join(shots, 'merge.png') });
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.merge p.ok');
await page.keyboard.press('Escape');
const after = await list();
assert.deepEqual(after.map((e) => e.headword).sort(), ['بَيْت', 'كِتَاب', 'نَجْم', 'قَلَم'.replace(/[ً-ْ]/g, '') === 'قلم' ? (await get(ids[1])).headword : ''].sort());
assert.equal((await get(ids[0])).senses[0].translations[0].text, 'livre, ouvrage', 'their edit taken');
assert.equal((await get(ids[3])).senses[0].translations[0].text, 'foyer', 'conflict resolved as theirs');
await page.keyboard.press(`${mod}+KeyZ`);
await page.waitForFunction(() => window.lex.invoke('entries:list').then((l) => l.length === 4 && !l.some((e) => e.headword === 'نَجْم')));
assert.equal((await get(ids[3])).senses[0].translations[0].text, 'logis', 'merge undone');

// ── Statistics ──────────────────────────────────────────────────────────
await page.keyboard.press('F8');
await page.waitForSelector('.stats .hbar');
await page.screenshot({ path: join(shots, 'stats.png') });
await page.keyboard.press('Escape');

await app.close();
console.log('AI panel/batch/review, history, backups, share & merge, stats: OK');
console.log('E2E pro test passed ✔');
