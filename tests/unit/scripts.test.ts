/**
 * Fula in its other scripts: Adlam (ff-Adlm) and Ajami (ff-Arab, Arabic script).
 * Alphabet order, chapters, transliteration, phonetic typing, search, direction,
 * fonts, bulk script conversion, and their place in a project.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import {
  alphabeticalKey, entryChapter, isRtlLanguage, listSep, scriptOf, searchNormalize, type CollationSettings,
} from '@shared/lang/sortKey';
import {
  ADLAM_LATIN, adlamChapter, adlamChar, adlamExpand, adlamKey, adlamLetter, adlamToLatin, latinToAdlam,
} from '@shared/lang/adlam';
import { AJAMI_ADAMAWA, AJAMI_LETTERS, AJAMI_VOWEL_SIGNS, parseCustomLetters } from '@shared/lang/ajami';
import { BUNDLED_FAMILIES, ajamiFamily } from '@shared/fonts/registry';
import { ffScript, ffStandardize } from '@shared/lang/fulfulde';
import { arabicChapter } from '@shared/lang/arabic/collate';
import { formatNumber } from '@shared/lang/numerals';
import { missingChars, readFontInfo, woffToSfnt } from '@shared/fonts/sfnt';
import { canConvert, convertScriptInEntry } from '@shared/bulk';
import { guessMapping } from '@shared/import/mapping';
import { buildRequest, languageName } from '@shared/ai/tasks';
import { printCss } from '@shared/layout/printCss';
import { defaultLayout } from '@shared/layout/settings';
import { emptyEntry, type EntryDoc } from '@shared/types';
import { BUILTIN_FIELDS, defaultSettings } from '../../src/main/db/defaults';
import { Project } from '../../src/main/db/Project';

const A = latinToAdlam;
const adlm: CollationSettings = { lang: 'ff-Adlm', sortMode: 'alphabetical' };
const sorted = (words: string[], s: CollationSettings) => [...words].sort((a, b) => {
  const ka = alphabeticalKey(a, s), kb = alphabeticalKey(b, s);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
});

describe('Adlam letters', () => {
  it('has 34 letters with capitals at U+1E900 and small letters at U+1E922', () => {
    expect(ADLAM_LATIN).toHaveLength(34);
    expect(adlamChar(0, true)).toBe('\u{1E900}');
    expect(adlamChar(0)).toBe('\u{1E922}');
    expect(adlamLetter('\u{1E943}')).toEqual({ index: 33, capital: false });
    expect(adlamChar(7)).toBe('𞤩'); // bhe = ɓ
  });
});

describe('Adlam dictionary order', () => {
  it('follows the Adlam alphabet (a d l m b s p ɓ r e f i o ɗ ƴ w n k y u j c h q g ɲ t ŋ), not the Latin one', () => {
    const words = ['baaba', 'daande', 'alkulal', 'laamɗo', 'ɓii', 'muusa', 'saare', 'ɗemngal', 'ŋari', 'tati'];
    expect(sorted(words.map(A), adlm).map(adlamToLatin)).toEqual(
      ['alkulal', 'daande', 'laamɗo', 'muusa', 'baaba', 'saare', 'ɓii', 'ɗemngal', 'tati', 'ŋari']);
  });

  it('sorts a long vowel or a geminate as the doubled letter, capitals with small letters', () => {
    // l comes before b in Adlam: baala < Baaba
    expect(sorted([A('bala'), A('baala'), A('Baaba')], adlm).map(adlamToLatin)).toEqual(['baala', 'Baaba', 'bala']);
    expect(sorted([A('wota'), A('wotta'), A('wodi')], adlm).map(adlamToLatin)).toEqual(['wodi', 'wota', 'wotta']);
  });

  it('files entries under the capital of their first letter', () => {
    expect(adlamChapter(A('baaba'))).toBe('𞤄');
    expect(adlamChapter(A('Ɓii'))).toBe('𞤇');
    expect(entryChapter({ headword: A('alkulal') }, adlm)).toBe('𞤀');
    expect(entryChapter({ headword: '123' }, adlm)).toBe('#');
  });

  it('recognises Adlam text even when the language code has no script', () => {
    const ff: CollationSettings = { lang: 'ff', sortMode: 'alphabetical' };
    expect(entryChapter({ headword: A('daande') }, ff)).toBe('𞤁');
  });
});

describe('Latin ⇄ Adlam', () => {
  it('writes long vowels with the lengtheners and geminates with the gemination mark', () => {
    expect(A('baaba')).toBe('𞤦𞤢𞥄𞤦𞤢');
    expect(A('ɓii')).toBe('𞤩𞤭𞥅');
    expect(A('ɓiɗɗo')).toBe('𞤩𞤭𞤯𞥆𞤮');
    expect(A('Pulaar')).toBe('𞤆𞤵𞤤𞤢𞥄𞤪');
  });

  it('turns regional spellings into the standard letters first (ñ = ɲ)', () => {
    expect(A('ñaamde')).toBe(A('ɲaamde'));
  });

  it('converts digits and punctuation', () => {
    expect(A('2024, 7?')).toBe('𞥒𞥐𞥒𞥔⹁ 𞥗؟');
  });

  it('goes back to Latin', () => {
    for (const w of ['baaba', 'ɓiɗɗo', 'Ɲaamde', 'ŋari', 'ƴiiƴam', "ka'e", 'Kaaɓe 12, ko?']) {
      expect(adlamToLatin(A(w)), w).toBe(ffStandardize(w));
    }
  });
});

describe('typing Adlam from a Latin keyboard', () => {
  const type = (keys: string) => {
    let s: string[] = [];
    for (const k of keys) {
      const r = adlamKey(s.join(''), k);
      if (!r) { s.push(k); continue; }
      s = [...s.slice(0, s.length - r.remove), ...r.insert];
    }
    return s.join('');
  };
  it('types letters, long vowels and geminates', () => {
    expect(type('baaba')).toBe(A('baaba'));
    expect(type('Pulaar')).toBe(A('Pulaar'));
    expect(type('wotta')).toBe(A('wotta'));
  });
  it('cycles b d y n with ;', () => {
    expect(type('b;ii')).toBe(A('ɓii'));
    expect(type('d;emngal')).toBe(A('ɗemngal'));
    expect(type('y;iiy;am')).toBe(A('ƴiiƴam'));
    expect(type('n;aamde')).toBe(A('ɲaamde'));
    expect(type('n;;ari')).toBe(A('ŋari'));
    expect(type('n;;;')).toBe('𞤲⁏');
    expect(type('a;')).toBe('𞤢⁏');
  });
  it('types digits, the hamza and punctuation', () => {
    expect(type('12, ka\'e?')).toBe(A('12, ka\'e?'));
  });
});

describe('search', () => {
  it('finds Adlam from Latin and the other way round', () => {
    expect(searchNormalize(A('Ɓiɗɗo'))).toBe(searchNormalize('ɓiɗɗo'));
    expect(searchNormalize('𞤦𞤢𞥄𞤦𞤢')).toBe('baaba');
    expect(adlamExpand('𞤦𞤢𞥄𞤦𞤢')).toBe('𞤦𞤢𞤢𞤦𞤢');
  });
});

describe('language codes', () => {
  it('reads the script of a code', () => {
    expect(scriptOf('ff-Adlm')).toBe('Adlm');
    expect(scriptOf('ff-adlm')).toBe('Adlm');
    expect(scriptOf('ff')).toBeUndefined();
    expect(ffScript('ff')).toBe('Latn');
    expect(ffScript('ff-Arab')).toBe('Arab');
    expect(ffScript('fr')).toBeNull();
  });
  it('knows the direction of each script', () => {
    expect(isRtlLanguage('ff-Adlm')).toBe(true);
    expect(isRtlLanguage('ff-Arab')).toBe(true);
    expect(isRtlLanguage('ff')).toBe(false);
    expect(isRtlLanguage('ff-Latn')).toBe(false);
    expect(isRtlLanguage('ku-Latn')).toBe(false);
    expect(isRtlLanguage('ar')).toBe(true);
  });
  it('separates lists with the comma of the script', () => {
    expect(listSep('ff-Adlm')).toBe('⹁ ');
    expect(listSep('ff-Arab')).toBe('، ');
    expect(listSep('ff')).toBe(', ');
  });
  it('numbers pages with Adlam digits', () => {
    expect(formatNumber(2024, 'adlam')).toBe('𞥒𞥐𞥒𞥔');
  });
});

describe('Ajami and the extended Arabic letters', () => {
  const ar: CollationSettings = { lang: 'ff-Arab', sortMode: 'alphabetical' };
  it('sorts each extended letter right after its base letter (they used to be ignored)', () => {
    expect(sorted(['تاج', 'پدر', 'بيت'], ar)).toEqual(['بيت', 'پدر', 'تاج']);
    expect(sorted(['قلم', 'ڤيلا', 'فيل'], ar)).toEqual(['فيل', 'ڤيلا', 'قلم']);
    expect(sorted(['لون', 'گاو', 'كتاب'], ar)).toEqual(['كتاب', 'گاو', 'لون']);
    expect(sorted(['ٻالا', 'پالا', 'بالا', 'تالا'], ar)).toEqual(['بالا', 'پالا', 'ٻالا', 'تالا']);
  });
  it('sorts the Adamawa letters ࢡ after ب and ࢨ ࢩ after ي', () => {
    expect(sorted(['تاج', 'ࢡالا', 'بالا'], ar)).toEqual(['بالا', 'ࢡالا', 'تاج']);
    expect(sorted(['ࢨا', 'يا', 'ࢩا'], ar)).toEqual(['يا', 'ࢨا', 'ࢩا']);
    expect(entryChapter({ headword: 'ࢡالا' }, ar)).toBe('ࢡ');
  });
  it('gives extended letters their own chapter', () => {
    expect(arabicChapter('پدر')).toBe('پ');
    expect(entryChapter({ headword: 'ڤيلا' }, ar)).toBe('ڤ');
  });
  it('does not strip «ال» from Ajami words (only Arabic has that article)', () => {
    expect(entryChapter({ headword: 'الفا' }, { ...ar, ignoreArticle: true })).toBe('أ');
    expect(entryChapter({ headword: 'الفيل' }, { lang: 'ar', sortMode: 'alphabetical', ignoreArticle: true })).toBe('ف');
  });
  it('keeps the custom letters of the author tidy', () => {
    expect(parseCustomLetters('ب ڢ, ڢ  ݣ')).toEqual(['ب', 'ڢ', 'ݣ']);
    expect(parseCustomLetters('ںٜ ڽ')).toEqual(['ںٜ', 'ڽ']);
  });
});

describe('fonts', () => {
  const sfnt = (family: string, subset: string) => woffToSfnt(new Uint8Array(readFileSync(resolve(__dirname,
    `../../node_modules/@fontsource/${family}/files/${family}-${subset}-400-normal.woff`))), (d) => new Uint8Array(inflateSync(d)));
  it('Noto Sans Adlam has every letter, mark, digit and the punctuation', () => {
    const all = ADLAM_LATIN.map((_, i) => adlamChar(i) + adlamChar(i, true)).join('')
      + '\u{1E944}\u{1E945}\u{1E946}\u{1E947}\u{1E948}\u{1E949}\u{1E94A}\u{1E94B}𞥐𞥑𞥒𞥓𞥔𞥕𞥖𞥗𞥘𞥙𞥞𞥟⹁⁏؟';
    expect(missingChars(sfnt('noto-sans-adlam', 'adlam'), all)).toEqual([]);
  });
  it('every bundled Arabic font has the Ajami letters and vowel signs', () => {
    const text = AJAMI_LETTERS.map(([l]) => l).join('') + AJAMI_VOWEL_SIGNS.map(([m]) => m).join('');
    for (const f of ['amiri', 'scheherazade-new', 'noto-naskh-arabic', 'noto-sans-arabic']) {
      expect(missingChars(sfnt(f, 'arabic'), text), f).toEqual([]);
    }
  });
  it('knows which bundled Arabic fonts have the Adamawa Ajami letters', () => {
    const text = AJAMI_ADAMAWA.map(([l]) => l).join('');
    for (const [fam, slug] of [['Amiri', 'amiri'], ['Scheherazade New', 'scheherazade-new'], ['Noto Naskh Arabic', 'noto-naskh-arabic'], ['Noto Sans Arabic', 'noto-sans-arabic']]) {
      const font = sfnt(slug, 'arabic');
      const has = missingChars(font, text).length === 0;
      expect(readFontInfo(font).scripts.ajami, fam).toBe(has);
      expect(BUNDLED_FAMILIES.find((f) => f.family === fam)!.scripts.ajami, fam).toBe(has);
    }
    expect(ajamiFamily('Amiri')).toBe('Scheherazade New'); // Amiri lacks ࢡ ࢨ ࢩ
    expect(ajamiFamily('Noto Naskh Arabic')).toBe('Noto Naskh Arabic');
    expect(ajamiFamily('My Imported Font')).toBe('My Imported Font');
  });
  it('print styles use Noto Sans Adlam for Adlam text and the Arabic font for Ajami', () => {
    const css = printCss(defaultLayout('ff-Adlm'));
    expect(css).toMatch(/\[lang="ff-Adlm"\] \{ font-family: 'Noto Sans Adlam'/);
    expect(css).toMatch(/\[lang="ff-Arab"\] \{ font-family: 'Scheherazade New'/); // the default Amiri lacks ࢡ ࢨ ࢩ
    expect(printCss({ ...defaultLayout('ff-Adlm'), fonts: { arabic: 'Noto Naskh Arabic', latin: 'Noto Serif' } }))
      .toMatch(/\[lang="ff-Arab"\] \{ font-family: 'Noto Naskh Arabic'/);
  });
});

describe('changing script in bulk', () => {
  const fields = BUILTIN_FIELDS.map((b, i) => ({ id: b.key, builtin: true, visible: true, position: i, ...b }));
  const entry = (): EntryDoc => {
    const e = emptyEntry(['ff', 'ff-Adlm'], 'كتاب');
    e.senses[0].translations[0].text = 'deftere';
    e.senses[0].examples = [{ id: 'x1', texts: { ar: 'قرأت الكتاب', ff: 'Mi janngii deftere nde' } }];
    return e;
  };

  it('fills the Adlam translations from the Latin ones', () => {
    const r = convertScriptInEntry(entry(), { from: 'tr:ff', to: 'tr:ff-Adlm', direction: 'toAdlam', onlyEmpty: true }, fields);
    const tr = r.doc!.senses[0].translations;
    expect(tr.find((t) => t.lang === 'ff-Adlm')!.text).toBe(A('deftere'));
    expect(tr.find((t) => t.lang === 'ff')!.text).toBe('deftere');
    expect(r.hits).toHaveLength(1);
    // Applied twice: nothing left to do.
    expect(convertScriptInEntry(r.doc!, { from: 'tr:ff', to: 'tr:ff-Adlm', direction: 'toAdlam', onlyEmpty: true }, fields).doc).toBeNull();
  });

  it('converts examples into another language of the same example', () => {
    const r = convertScriptInEntry(entry(), { from: 'ex:ff', to: 'ex:ff-Adlm', direction: 'toAdlam', onlyEmpty: true }, fields);
    expect(r.doc!.senses[0].examples[0].texts['ff-Adlm']).toBe(A('Mi janngii deftere nde'));
  });

  it('refuses meaningless pairs', () => {
    expect(canConvert({ from: 'tr:ff', to: 'tr:ff' }, fields)).toBe(false);
    expect(canConvert({ from: 'ex:ff', to: 'tr:ff-Adlm' }, fields)).toBe(false);
    expect(canConvert({ from: 'headword', to: 'tr:ff-Adlm' }, fields)).toBe(true);
  });
});

describe('Adlam and Ajami elsewhere in the app', () => {
  it('recognises column headers when importing', () => {
    const settings = defaultSettings({ title: 't', author: '', languages: [
      { code: 'ar', role: 'source', position: 0 }, { code: 'ff', role: 'target', position: 1 },
      { code: 'ff-Adlm', role: 'target', position: 2 }, { code: 'ff-Arab', role: 'target', position: 3 }] });
    const fields = BUILTIN_FIELDS.map((b, i) => ({ id: b.key, builtin: true, visible: true, position: i, ...b }));
    const map = guessMapping([['Arabe', 'Pular', 'Pular (Adlam)', 'Ajami'], ['كتاب', 'deftere', A('deftere'), 'دٜفْتٜرٜ']],
      { settings, fields, existing: [] }, true);
    expect(map.slice(1)).toEqual(['tr:ff', 'tr:ff-Adlm', 'tr:ff-Arab']);
  });

  it('tells the AI model which script to write', () => {
    expect(languageName('ff-Adlm')).toBe('Fula in Adlam script');
    expect(languageName('ff-Arab')).toBe('Fula in Ajami (Arabic script)');
    const settings = defaultSettings({ title: 't', author: '', languages: [
      { code: 'fr', role: 'source', position: 0 }, { code: 'ff-Adlm', role: 'target', position: 1 }] });
    const r = buildRequest('translate', emptyEntry(['ff-Adlm'], 'livre'), { settings, fields: [] });
    expect(r.system).toContain('Adlam script');
    expect(r.system).not.toContain('never use Ajami or Adlam');
  });
});

describe('an Adlam dictionary', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lex-adlm-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const entry = (headword: string, fr: string): EntryDoc => {
    const e = emptyEntry(['fr'], headword);
    e.senses[0].translations[0].text = fr;
    return e;
  };
  const langs = [{ code: 'ff-Adlm', role: 'source' as const, position: 0 }, { code: 'fr', role: 'target' as const, position: 1 }];

  it('lists, files and finds entries by the Adlam alphabet', () => {
    const p = Project.create(join(dir, 'adlam.lexproj'), { title: 'Adlam', languages: langs });
    for (const [w, fr] of [['baaba', 'père'], ['daande', 'voix'], ['alkulal', 'lettre'], ['ɓii', 'enfant']]) p.saveEntry(entry(A(w), fr));
    expect(p.listEntries().map((e) => adlamToLatin(e.headword))).toEqual(['alkulal', 'daande', 'baaba', 'ɓii']);
    expect(p.stats().byChapter.map((c) => c.chapter)).toEqual(['𞤀', '𞤁', '𞤄', '𞤇']);
    const find = (text: string) => p.search({ text, scope: 'all', status: 'all' }).map((id) => adlamToLatin(p.getEntry(id)!.headword));
    expect(find('baaba')).toEqual(['baaba']);
    expect(find(A('Ɓii'))).toEqual(['ɓii']);
    expect(find('voix')).toEqual(['daande']);
    p.close();
  });

  it('re-indexes older projects so Adlam entries can be found in Latin', () => {
    const path = join(dir, 'old.lexproj');
    const p = Project.create(path, { languages: langs });
    p.saveEntry(entry(A('baaba'), 'père'));
    p.close();
    // A file written by 1.1.0: Adlam kept as is in the search text, collation version 2.
    const db = new DatabaseSync(path);
    db.exec(`UPDATE entries SET headword_plain = headword, sort_key = 'zzz', chapter = '?';
             UPDATE search_fts SET headword = (SELECT headword FROM entries LIMIT 1);
             UPDATE meta SET value = '2' WHERE key = 'collation_version'`);
    db.close();
    const q = Project.open(path);
    expect(q.listEntries()[0].chapter).toBe('𞤄');
    expect(q.search({ text: 'baaba', scope: 'all', status: 'all' })).toHaveLength(1);
    q.close();
  });
});
