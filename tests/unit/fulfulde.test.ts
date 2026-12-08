/**
 * Fulfulde / Pular: dictionary order with its own letters, chapters, typing
 * with «;», font coverage, and its place in the rest of the app (projects,
 * reverse index, import headers, AI prompts).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { alphabeticalKey, entryChapter, searchNormalize, type CollationSettings } from '@shared/lang/sortKey';
import { ffPostfix, ffStandardize } from '@shared/lang/fulfulde';
import { latinChapter } from '@shared/lang/latin/collate';
import { arabicSortKey } from '@shared/lang/arabic/collate';
import { missingChars, readFontInfo, woffToSfnt } from '@shared/fonts/sfnt';
import { guessMapping } from '@shared/import/mapping';
import { buildRequest } from '@shared/ai/tasks';
import { emptyEntry, type EntryDoc } from '@shared/types';
import { BUILTIN_FIELDS, defaultSettings } from '../../src/main/db/defaults';
import { Project } from '../../src/main/db/Project';

const ff: CollationSettings = { lang: 'ff', sortMode: 'alphabetical' };
const sorted = (words: string[], s = ff) => [...words].sort((a, b) => {
  const ka = alphabeticalKey(a, s), kb = alphabeticalKey(b, s);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
});

describe('Fulfulde dictionary order', () => {
  it('puts ɓ after b, ɗ after d, ɲ and ŋ after n, ƴ after y', () => {
    expect(sorted(['ɓii', 'bota', 'caggal', 'ɓaawo', 'baaba', 'ɗemngal', 'duuɓi', 'ena'])).toEqual(
      ['baaba', 'bota', 'ɓaawo', 'ɓii', 'caggal', 'duuɓi', 'ɗemngal', 'ena']);
    expect(sorted(['ŋari', 'nder', 'ɲalɗi', 'nyiiri', 'o'])).toEqual(['nder', 'nyiiri', 'ɲalɗi', 'ŋari', 'o']);
    expect(sorted(['ƴiiƴam', 'yiyde', 'yaa', 'ƴeewde', 'z'])).toEqual(['yaa', 'yiyde', 'ƴeewde', 'ƴiiƴam', 'z']);
  });

  it('compares inside the word too, and long vowels after short ones', () => {
    expect(sorted(['laɓɓal', 'labbal', 'lacce'])).toEqual(['labbal', 'laɓɓal', 'lacce']);
    expect(sorted(['baali', 'bali', 'balde'])).toEqual(['baali', 'balde', 'bali']);
  });

  it('treats regional spellings as the standard letters', () => {
    expect(ffStandardize('ñaamde')).toBe('ɲaamde');
    expect(ffStandardize("'yiiyam")).toBe('ƴiiyam');
    expect(alphabeticalKey('ñaamde', ff).split('\u0001')[0]).toBe(alphabeticalKey('ɲaamde', ff).split('\u0001')[0]);
    expect(sorted(['ñaamde', 'nyaamde', 'ŋaari'])).toEqual(['nyaamde', 'ñaamde', 'ŋaari']);
  });

  it('ignores case at the first level and puts lower case first', () => {
    expect(sorted(['Ɓaawo', 'ɓaawo', 'Baaba'])).toEqual(['Baaba', 'ɓaawo', 'Ɓaawo']);
  });

  it('files entries under their own letter', () => {
    const ch = (w: string) => entryChapter({ headword: w }, ff);
    expect(['ɓii', 'ɗemngal', 'ɲalɗi', 'ñaamde', 'ŋari', 'ƴiiƴam', 'Ɓaleewol', 'baaba', 'éclair'].map(ch))
      .toEqual(['Ɓ', 'Ɗ', 'Ɲ', 'Ɲ', 'Ŋ', 'Ƴ', 'Ɓ', 'B', 'E']);
  });

  it('outside Fulfulde, hooked letters sort as variants of their base letter', () => {
    const fr: CollationSettings = { lang: 'fr', sortMode: 'alphabetical' };
    expect(sorted(['bœuf', 'ɓaawo', 'avoir', 'cœur'], fr)).toEqual(['avoir', 'ɓaawo', 'bœuf', 'cœur']);
    expect(latinChapter('ɓaawo', 'fr')).toBe('B');
  });

  it('no longer ignores letters of other scripts (they used to give empty sort keys)', () => {
    const ru: CollationSettings = { lang: 'ru', sortMode: 'alphabetical' };
    expect(sorted(['вода', 'арбуз', 'банан'], ru)).toEqual(['арбуз', 'банан', 'вода']);
    expect(entryChapter({ headword: 'вода' }, ru)).toBe('В');
  });

  it('keeps Arabic sorting unchanged', () => {
    expect(arabicSortKey('كتاب', {}) < arabicSortKey('كتب', {})).toBe(true);
  });

  it('keeps ɓ and b distinct letters for search and duplicates', () => {
    expect(searchNormalize('ɓale')).not.toBe(searchNormalize('bale'));
    expect(searchNormalize('Ɓaleewol')).toBe('ɓaleewol');
  });
});

describe('typing Fulfulde with ;', () => {
  const type = (keys: string) => {
    let s = '';
    for (const k of keys) {
      const next = k === ';' ? ffPostfix(s.slice(-1)) : null;
      s = next === null ? s + k : s.slice(0, -1) + next;
    }
    return s;
  };
  it('turns the previous letter into its Fulfulde variant', () => {
    expect(type('b;aawo')).toBe('ɓaawo');
    expect(type('d;emngal')).toBe('ɗemngal');
    expect(type('y;iiy;am')).toBe('ƴiiƴam');
    expect(type('n;ald;i')).toBe('ɲalɗi');
    expect(type('n;;ari')).toBe('ŋari');
    expect(type('n;;;aamde')).toBe('ñaamde');
    expect(type('B;aleewol')).toBe('Ɓaleewol');
    expect(type('N;;')).toBe('Ŋ');
  });
  it('still types a semicolon', () => {
    expect(type('a; e')).toBe('a; e');
    expect(type('b;;')).toBe('b;');
    expect(type('n;;;;')).toBe('n;');
  });
});

describe('fonts', () => {
  const sfnt = (family: string, subset: string) => woffToSfnt(new Uint8Array(readFileSync(resolve(__dirname,
    `../../node_modules/@fontsource/${family}/files/${family}-${subset}-400-normal.woff`))), (d) => new Uint8Array(inflateSync(d)));
  it('the default Latin font (Noto Serif) has every Fulfulde letter', () => {
    const font = sfnt('noto-serif', 'latin-ext');
    expect(missingChars(font, 'ɓɗŋɲƴƁƊŊƝƳ')).toEqual([]);
    expect(readFontInfo(font).scripts.african).toBe(true);
  });
  it('detects fonts that lack them', () => {
    expect(readFontInfo(sfnt('amiri', 'latin-ext')).scripts.african).toBe(false);
  });
});

describe('Fulfulde in a project', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lex-ff-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const entry = (headword: string, fr = ''): EntryDoc => {
    const e = emptyEntry(['fr'], headword);
    e.senses[0].translations[0].text = fr;
    return e;
  };

  it('a Pular–French dictionary lists entries in Fulfulde order, by Fulfulde letters', () => {
    const p = Project.create(join(dir, 'pular.lexproj'), {
      title: 'Pular', languages: [{ code: 'ff', role: 'source', position: 0 }, { code: 'fr', role: 'target', position: 1 }],
    });
    for (const [w, fr] of [['ɓii', 'enfant'], ['baaba', 'père'], ['nder', 'dans'], ['ŋari', 'beauté'], ['ɲalɗi', 'journée'], ['ƴiiƴam', 'sang'], ['yaa', 'aller']]) {
      p.saveEntry(entry(w, fr));
    }
    expect(p.listEntries().map((e) => e.headword)).toEqual(['baaba', 'ɓii', 'nder', 'ɲalɗi', 'ŋari', 'yaa', 'ƴiiƴam']);
    expect(p.stats().byChapter.map((c) => c.chapter)).toEqual(['B', 'Ɓ', 'N', 'Ɲ', 'Ŋ', 'Y', 'Ƴ']);
    const find = (text: string) => p.search({ text, scope: 'all', status: 'all' }).map((id) => p.getEntry(id)!.headword);
    expect(find('ɓii')).toEqual(['ɓii']);
    expect(find('Ɲalɗi')).toEqual(['ɲalɗi']);
    expect(find('sang')).toEqual(['ƴiiƴam']);
    p.close();
  });

  it('re-sorts projects saved with the old rules when they are opened', () => {
    const path = join(dir, 'old.lexproj');
    const p = Project.create(path, { languages: [{ code: 'ff', role: 'source', position: 0 }, { code: 'fr', role: 'target', position: 1 }] });
    p.saveEntry(entry('ɓii'));
    p.close();
    // Simulate a file written by 1.0.0: wrong key and chapter, no collation version.
    const db = new DatabaseSync(path);
    db.exec("UPDATE entries SET sort_key = 'zzz', chapter = 'I'; DELETE FROM meta WHERE key = 'collation_version'");
    db.close();
    const q = Project.open(path);
    expect(q.listEntries()[0].chapter).toBe('Ɓ');
    q.close();
  });

  it('a French–Fulfulde dictionary sorts its Fulfulde reverse index in Fulfulde order', async () => {
    const { buildReverseIndex } = await import('@shared/layout/reverseIndex');
    const entries = [entry('enfant', 'ɓii'), entry('père', 'baaba'), entry('beauté', 'ŋari'), entry('dans', 'nder')]
      .map((e) => ({ ...e, senses: e.senses.map((s) => ({ ...s, translations: s.translations.map((t) => ({ ...t, lang: 'ff' })) })) }));
    const idx = buildReverseIndex(entries as never, 'ff');
    expect(JSON.stringify(idx)).toMatch(/baaba.*ɓii.*nder.*ŋari/);
  });

  it('recognises Fulfulde column headers when importing', () => {
    const settings = defaultSettings({ title: 't', author: '' });
    const fields = BUILTIN_FIELDS.map((b, i) => ({ id: b.key, builtin: true, visible: true, position: i, ...b }));
    for (const h of ['Pular', 'Fulfulde', 'Peul', 'الفولانية']) {
      expect(guessMapping([['Arabe', h], ['كتاب', 'deftere']], { settings, fields, existing: [] }, true)[1], h).toBe('tr:ff');
    }
  });

  it('tells the AI model how to write Fulfulde', () => {
    const settings = defaultSettings({ title: 't', author: '', languages: [
      { code: 'ar', role: 'source', position: 0 }, { code: 'ff', role: 'target', position: 1 }] });
    const r = buildRequest('translate', emptyEntry(['ff'], 'كتاب'), { settings, fields: [] });
    expect(r.system).toContain('Fula (Fulfulde / Pular)');
    expect(r.system).toContain('ɓ ɗ ɲ ŋ ƴ');
    const plain = buildRequest('translate', emptyEntry(['fr'], 'كتاب'), { settings: defaultSettings({ title: 't', author: '' }), fields: [] });
    expect(plain.system).not.toContain('ɓ');
  });
});
