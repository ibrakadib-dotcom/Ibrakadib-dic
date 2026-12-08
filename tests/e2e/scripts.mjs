/**
 * Fula in Adlam and in Ajami, end to end through the real UI:
 *   - an Adlam–Latin–Ajami dictionary created from the New project dialog
 *     (Adlam headwords are right to left, in Noto Sans Adlam);
 *   - typing Adlam from a Latin keyboard (aa → 𞤢𞥄, b; → 𞤩, digits), undo, and
 *     turning that off;
 *   - the on-screen Adlam keyboard (letters with their Latin names, capitals,
 *     marks) and the Ajami keyboard (Adamawa letters ࢡ ࢨ ࢩ, extended letters,
 *     the author's own letters), each following the field's language;
 *   - warning when the Arabic font lacks the Adamawa letters;
 *   - Adlam alphabet order and chapters, search in Latin letters;
 *   - bulk conversion of the Adlam headwords into the Latin translations;
 *   - Adlam and Ajami reach the PDF in their fonts (Ajami in Scheherazade New
 *     when the book's Arabic font, Amiri by default, lacks ࢡ ࢨ ࢩ).
 *
 *   npm run build && node tests/e2e/scripts.mjs      (Linux CI: xvfb-run node …)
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
const work = mkdtempSync(join(tmpdir(), 'lex-adlm-'));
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

// ── New Adlam – Fula (Latin) – Ajami project ────────────────────────────
await setSave(join(work, 'adlam.lexproj'));
await page.click('.welcome-actions .btn.primary');
await page.fill('.modal input >> nth=0', '𞤅𞤢𞤺𞥆𞤭𞤼𞤮𞥅𞤪𞤣𞤫');
const selects = page.locator('.modal select');
const offered = await selects.nth(0).locator('option').allTextContents();
assert.ok(offered.includes('الفولانية بحرف أدلم') && offered.includes('الفولانية بالعجمي (حرف عربي)'), 'both scripts offered');
await selects.nth(0).selectOption('ff-Adlm');
await selects.nth(1).selectOption('ff');
await selects.nth(2).selectOption('ff-Arab');
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.toolbar');

const headword = () => page.inputValue('.headword-input');
const latinTr = '.tr-lang:nth-child(1) .tr-list input';
const ajamiTr = '.tr-lang:nth-child(2) .tr-list input';
const newEntry = async () => {
  await page.keyboard.press(`${mod}+KeyN`);
  await page.waitForFunction(() => document.activeElement?.classList.contains('headword-input'));
};

// ── Typing Adlam from the Latin keyboard ────────────────────────────────
await newEntry();
assert.equal(await page.getAttribute('.headword-input', 'lang'), 'ff-Adlm');
assert.equal(await page.getAttribute('.headword-input', 'dir'), 'rtl');
assert.match(await page.getAttribute('.headword-input', 'class'), /script-adlam/);
assert.match(await page.$eval('.headword-input', (e) => getComputedStyle(e).fontFamily), /Noto Sans Adlam/);
await page.keyboard.type('baaba');
assert.equal(await headword(), '𞤦𞤢𞥄𞤦𞤢', 'letters and the alif lengthener');
await page.fill(ajamiTr, 'بَابَ');

await newEntry();
await page.keyboard.type('b;ii');
assert.equal(await headword(), '𞤩𞤭𞥅', 'b; → 𞤩 (ɓ), ii → 𞤭𞥅');
await page.keyboard.press(`${mod}+KeyZ`);
assert.notEqual(await headword(), '𞤩𞤭𞥅', 'undo works');
await page.keyboard.press(`${mod}+KeyA`);
await page.keyboard.type('b;ii');
// The Latin translation field is not converted.
await page.click(latinTr);
await page.keyboard.type('b;ii');
assert.equal(await page.inputValue(latinTr), 'ɓii', 'Latin Fula field keeps Latin letters (with «;»)');

await newEntry();
await page.keyboard.type('Daande 2');
assert.equal(await headword(), '𞤁𞤢𞥄𞤲𞤣𞤫 𞥒', 'capitals and Adlam digits');
await page.keyboard.press(`${mod}+KeyA`);
await page.keyboard.type('daande');

// ── On-screen keyboards ────────────────────────────────────────────────
await page.keyboard.press(`${mod}+KeyK`);
await page.waitForSelector('.adlam-keyboard'); // follows the focused Adlam field
assert.equal(await page.locator('.adlam-keyboard .adlam-letter').count(), 34, '28 letters + 6 for loanwords');
assert.equal(await page.textContent('.adlam-keyboard .adlam-letter[title="ɓ"] .glyph'), '𞤩');
await newEntry();
for (const l of ['a', 'l', 'k', 'u', 'l', 'a', 'l']) await page.click(`.adlam-keyboard .adlam-letter[title="${l}"]`);
assert.equal(await headword(), '𞤢𞤤𞤳𞤵𞤤𞤢𞤤', 'letters from the on-screen keyboard');
await page.keyboard.press('Home');
await page.click('.adlam-keyboard .key.shift');
await page.click('.adlam-keyboard .adlam-letter[title="a"]');
await page.click('.adlam-keyboard .key.shift');
await page.keyboard.press('Delete');
assert.equal(await headword(), '𞤀𞤤𞤳𞤵𞤤𞤢𞤤', 'capital');
await page.keyboard.press('End');
await page.click('.adlam-keyboard .key.mark[title^="alif lengthener"]');
assert.equal(await headword(), '𞤀𞤤𞤳𞤵𞤤𞤢𞤤𞥄', 'marks');
await page.keyboard.press('Backspace');
await page.keyboard.press(`${mod}+KeyA`);
await page.keyboard.type('alkulal');
assert.equal(await headword(), '𞤢𞤤𞤳𞤵𞤤𞤢𞤤');
await page.waitForTimeout(300);
await page.screenshot({ path: join(shots, 'adlam-keyboard.png') });

// Phonetic typing can be turned off (to use a system Adlam keyboard).
await page.uncheck('.adlam-keyboard .kb-hint input[type=checkbox]');
await page.click('.headword-input');
await page.keyboard.press('End');
await page.keyboard.type('x');
assert.equal(await headword(), '𞤢𞤤𞤳𞤵𞤤𞤢𞤤x', 'no conversion when turned off');
await page.keyboard.press('Backspace');
await page.check('.adlam-keyboard .kb-hint input[type=checkbox]');

// The Ajami field brings the Ajami keyboard.
await page.click(ajamiTr);
await page.waitForSelector('.ajami-keyboard');
for (const k of ['ا', 'ل']) await page.click(`.ajami-keyboard .kb-letters .key:text-is("${k}")`);
await page.click('.ajami-keyboard .kb-extended .key[title="ng"]');
await page.click('.ajami-keyboard .key.mark[title="vowel sign dot below"]');
assert.equal(await page.inputValue(ajamiTr), 'الڭٜ', 'extended letters and Ajami vowel signs');
// The author's own letters, kept between sessions.
await page.click('.ajami-keyboard .kb-custom button.key');
await page.fill('.kb-custom-edit input', 'ݤ ڻ ݤ');
await page.click('.kb-custom-edit button[type=submit]');
assert.deepEqual(await page.$$eval('.ajami-keyboard .kb-custom .key.special', (els) => els.map((e) => e.textContent)), ['ݤ', 'ڻ']);
await page.click('.ajami-keyboard .kb-custom .key:text-is("ڻ")');
assert.equal(await page.inputValue(ajamiTr), 'الڭٜڻ', 'custom letter goes to the field that was being edited');
assert.equal(await page.evaluate(() => localStorage.getItem('ui.ajamiExtra')), 'ݤ ڻ');
// Adamawa letters, with the sound they write.
await page.fill(ajamiTr, '');
assert.deepEqual(await page.$$eval('.ajami-keyboard .kb-adamawa .key', (els) => els.map((e) => `${e.querySelector('.glyph').textContent}=${e.querySelector('.lat').textContent}`)),
  ['\u08A1=ɓ', 'ط=ɗ', '\u08A8=ƴ', '\u08A9=ɲ', '\u075D=ŋ?', '◌\u065C=e', '◌\u065B=o']);
await page.click('.ajami-keyboard .kb-adamawa .key[title^="beh with hamza above"]');
await page.click('.ajami-keyboard .kb-adamawa .key[title^="yeh with two dots below and hamza above"]');
assert.equal(await page.inputValue(ajamiTr), '\u08A1\u08A8');
// (ࢡ also on its own: the PDF text layer lists letters in their isolated form only.)
await page.fill(ajamiTr, 'اَلْكُلَلْ \u08A1َالِ \u08A1');
await page.waitForTimeout(300);
await page.screenshot({ path: join(shots, 'ajami-keyboard.png') });
await page.click('.headword-input');
await page.waitForSelector('.adlam-keyboard');
await page.keyboard.press(`${mod}+KeyK`);
// Selecting another entry saves the one being edited.
await page.click('.entry-row:has-text("𞤦𞤢𞥄𞤦𞤢")');
await page.waitForTimeout(600);

// ── More words; Adlam order and chapters ───────────────────────────────
await page.evaluate(async () => {
  const mk = (headword, ff) => ({
    id: crypto.randomUUID(), headword, sortAs: '', root: '', homonymNo: null, status: 'draft', aiFlag: false,
    fields: {}, relations: [], footnotes: [], images: [],
    senses: [{ id: crypto.randomUUID(), definition: '', fields: {}, examples: [], translations: ff ? [{ id: crypto.randomUUID(), lang: 'ff', text: ff }] : [] }],
  });
  // laamɗo, muusa, ŋari, ɗemngal
  for (const w of ['𞤤𞤢𞥄𞤥𞤯𞤮', '𞤥𞤵𞥅𞤧𞤢', '𞤽𞤢𞤪𞤭', '𞤯𞤫𞤥𞤲𞤺𞤢𞤤']) await window.lex.invoke('entries:save', mk(w, ''));
});
await page.reload();
await page.waitForSelector('.entry-list .entry-row');
await page.waitForTimeout(300);
const listOrder = () => page.$$eval('.entry-row .hw', (els) => els.map((e) => e.firstChild.textContent));
// a d l m b … ɓ … ɗ … ŋ
assert.deepEqual(await listOrder(), ['𞤢𞤤𞤳𞤵𞤤𞤢𞤤', '𞤣𞤢𞥄𞤲𞤣𞤫', '𞤤𞤢𞥄𞤥𞤯𞤮', '𞤥𞤵𞥅𞤧𞤢', '𞤦𞤢𞥄𞤦𞤢', '𞤩𞤭𞥅', '𞤯𞤫𞤥𞤲𞤺𞤢𞤤', '𞤽𞤢𞤪𞤭'],
  'Adlam alphabet order');
assert.deepEqual(await page.$$eval('.chapter-row span', (els) => els.map((e) => e.textContent)),
  ['𞤀', '𞤁', '𞤂', '𞤃', '𞤄', '𞤇', '𞤍', '𞤛']);
assert.equal(await page.getAttribute('.entry-row .hw >> nth=0', 'dir'), 'rtl');

await page.fill('.search input', 'laamɗo');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['𞤤𞤢𞥄𞤥𞤯𞤮'], 'Adlam found from Latin letters');
await page.fill('.search input', '');
await page.waitForTimeout(400);

// ── Bulk: Adlam headwords → Latin translations ─────────────────────────
await page.keyboard.press('Control+Alt+KeyF');
await page.waitForSelector('.bulk');
await page.click('.modal [role=tab]:has-text("تحويل الحرف")');
const conv = page.locator('.bulk select');
await conv.nth(0).selectOption('headword');
await conv.nth(1).selectOption('toLatin');
await conv.nth(2).selectOption('tr:ff');
await page.click('.modal-foot .btn:has-text("معاينة")');
await page.waitForSelector('.bulk-preview');
assert.match(await page.textContent('.bulk-preview'), /laamɗo/);
// «Don't overwrite» is on: 𞤩𞤭𞥅 already has its Latin translation, the 7 others get one.
assert.equal(await page.locator('.bulk-preview table.hits tr').count(), 7);
await page.click('.modal-foot .btn.primary');
await page.waitForSelector('.modal-foot .ok');
await page.keyboard.press('Escape');
await page.fill('.search input', 'ŋari');
await page.waitForTimeout(500);
assert.deepEqual(await listOrder(), ['𞤽𞤢𞤪𞤭']);
await page.click('.entry-row');
await page.waitForTimeout(300);
assert.equal(await page.inputValue(latinTr), 'ŋari', 'the Latin translation was written');
await page.fill('.search input', '');
await page.waitForTimeout(400);
await page.click('.entry-row:has-text("𞤢𞤤𞤳𞤵𞤤𞤢𞤤")');
await page.waitForTimeout(800);
await page.screenshot({ path: join(shots, 'adlam-dictionary.png') });

// ── Font warning: Amiri (the default) lacks ࢡ ࢨ ࢩ ──────────────────────
await page.click('.menubar .menu-title:has-text("الكتاب")');
await page.click('.menu-item:has-text("إعداد الصفحة")');
await page.waitForSelector('.modal');
await page.click('.modal [role=tab]:has-text("الخط والنص")');
const arabicSelect = page.locator('.modal label.field:has-text("الخط العربي") select');
assert.equal(await arabicSelect.inputValue(), 'Amiri');
await page.waitForSelector('.hint.warn:has-text("ࢡ")');
await arabicSelect.selectOption('Scheherazade New');
assert.equal(await page.locator('.hint.warn:has-text("ࢡ")').count(), 0, 'Scheherazade New has them');
await page.keyboard.press('Escape');

// ── PDF: Adlam in Noto Sans Adlam, Ajami in a font that has its letters ─
const pdf = join(work, 'adlam.pdf');
await setSave(pdf);
const r = await page.evaluate(() => window.lex.invoke('export:run',
  { format: 'pdf', chapters: [], approvedOnly: false, includeFrontMatter: false, includeIndexes: false, cropMarks: false, bleed: 0 }));
assert.ok(r && r.pages >= 1, 'PDF exported');
{
  const bytes = readFileSync(pdf);
  const fonts = [...new Set([...bytes.toString('latin1').matchAll(/\/BaseFont\s*\/([A-Za-z0-9+_-]+)/g)].map((m) => m[1]))];
  assert.ok(fonts.some((f) => /NotoSansAdlam/i.test(f)), `Noto Sans Adlam embedded (${fonts.join(', ')})`);
  assert.ok(fonts.some((f) => /Scheherazade/i.test(f)), 'Ajami in Scheherazade New (the book font Amiri lacks ࢡ)');
  assert.deepEqual(fonts.filter((f) => !/NotoSerif|Amiri|NotoSansAdlam|Scheherazade/i.test(f)), [], 'no system fallback font');
  const chars = new Set();
  const utf16 = (hex) => { const u = []; for (let i = 0; i < hex.length; i += 4) u.push(parseInt(hex.slice(i, i + 4), 16)); return String.fromCharCode(...u); };
  for (const [, s] of bytes.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let t = '';
    try { t = inflateSync(Buffer.from(s, 'latin1')).toString('latin1'); } catch { continue; }
    if (!t.includes('begincmap')) continue;
    for (const [, body] of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
      for (const [, u] of body.matchAll(/<[0-9A-Fa-f]+>\s*<([0-9A-Fa-f]+)>/g)) for (const ch of utf16(u)) chars.add(ch);
    }
    for (const [, body] of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const [, lo, hi, u] of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const first = utf16(u);
        const cp = first.codePointAt(0);
        for (let i = 0; i <= parseInt(hi, 16) - parseInt(lo, 16); i++) chars.add(String.fromCodePoint(cp + i));
      }
    }
  }
  for (const ch of ['𞤦', '𞤢', '𞥄', '𞤩', '𞤽', '𞤀', '\u08A1']) assert.ok(chars.has(ch), `${ch} is in the PDF text`);
  console.log(`PDF: ${bytes.length} bytes, fonts ${fonts.join(', ')}`);
}

await app.close();
console.log('Adlam/Ajami project, phonetic typing, on-screen keyboards, order & chapters, search, bulk conversion, PDF: OK');
console.log('E2E scripts test passed ✔');
