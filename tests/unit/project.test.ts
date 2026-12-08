import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Project } from '../../src/main/db/Project';
import { emptyEntry, newId, type EntryDoc } from '@shared/types';

let dir: string;
let p: Project;

function entry(headword: string, fr = '', extra: Partial<EntryDoc> = {}): EntryDoc {
  const e = emptyEntry(['fr'], headword);
  e.senses[0].translations[0].text = fr;
  return { ...e, ...extra };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lex-'));
  p = Project.create(join(dir, 'test.lexproj'), { title: 'Test' });
});
afterEach(() => {
  p.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('Project file', () => {
  it('creates, closes and reopens with the same data', () => {
    p.saveEntry(entry('كِتَاب', 'livre'));
    const path = p.path;
    p.close();
    p = Project.open(path);
    expect(p.settings.title).toBe('Test');
    expect(p.listEntries().map((e) => e.headword)).toEqual(['كِتَاب']);
    expect(p.listFields().some((f) => f.key === 'pos')).toBe(true);
  });

  it('refuses to overwrite an existing file', () => {
    expect(() => Project.create(p.path)).toThrow();
  });
});

describe('entries', () => {
  it('round-trips a full entry', () => {
    const e = entry('عَيْن', 'œil', { root: 'ع ي ن', homonymNo: 1, fields: { pos: 'noun', gender: 'f' } });
    e.senses[0].fields = { domain: '["medicine"]' };
    e.senses[0].examples.push({ id: newId(), texts: { ar: 'عين زرقاء', fr: 'un œil bleu' } });
    e.senses.push({ id: newId(), definition: 'ينبوع', translations: [{ id: newId(), lang: 'fr', text: 'source' }], examples: [], fields: {} });
    e.footnotes.push({ id: newId(), text: 'حاشية' });
    p.saveEntry(e);
    const back = p.getEntry(e.id)!;
    expect(back.senses).toHaveLength(2);
    expect(back.senses[1].translations[0].text).toBe('source');
    expect(back.senses[0].examples[0].texts.fr).toBe('un œil bleu');
    expect(back.senses[0].fields.domain).toBe('["medicine"]');
    expect(back.fields).toEqual({ pos: 'noun', gender: 'f' });
    expect(back.footnotes[0].text).toBe('حاشية');
    expect(back.root).toBe('ع ي ن');
  });

  it('lists entries in Arabic dictionary order, ignoring the article', () => {
    for (const w of ['القمر', 'باب', 'أمر', 'الشمس', 'كتاب']) p.saveEntry(entry(w));
    expect(p.listEntries().map((e) => e.headword)).toEqual(['أمر', 'باب', 'الشمس', 'القمر', 'كتاب']);
    expect(p.listEntries().map((e) => e.chapter)).toEqual(['أ', 'ب', 'ش', 'ق', 'ك']);
  });

  it('re-sorts everything when switching to root order', () => {
    p.saveEntry(entry('مَكْتَبَة', '', { root: 'ك ت ب' }));
    p.saveEntry(entry('كَبِير', '', { root: 'ك ب ر' }));
    p.saveEntry(entry('أَمِير', '', { root: 'أ م ر' }));
    p.updateSettings({ ...p.settings, sortMode: 'root' });
    expect(p.listEntries().map((e) => e.headword)).toEqual(['أَمِير', 'كَبِير', 'مَكْتَبَة']);
    expect(p.listEntries().map((e) => e.chapter)).toEqual(['أ', 'ك', 'ك']);
  });

  it('orders homonyms by their number', () => {
    p.saveEntry(entry('عين', 'source', { homonymNo: 2 }));
    p.saveEntry(entry('عين', 'œil', { homonymNo: 1 }));
    expect(p.listEntries().map((e) => e.gloss)).toEqual(['œil', 'source']);
  });

  it('soft-deletes and restores', () => {
    const e = p.saveEntry(entry('باب', 'porte'));
    p.deleteEntry(e.id);
    expect(p.listEntries()).toHaveLength(0);
    p.saveEntry(e);
    expect(p.listEntries()).toHaveLength(1);
    const ops = p.db.prepare('SELECT op FROM change_log ORDER BY id').all().map((r) => r.op);
    expect(ops).toEqual(['insert', 'delete', 'restore']);
  });
});

describe('cross-references', () => {
  it('follow the target headword when it is renamed', () => {
    const target = p.saveEntry(entry('كتاب', 'livre'));
    const src = entry('سفر', 'livre');
    src.relations.push({ id: newId(), type: 'synonym', toEntryId: target.id, toText: 'كتاب' });
    p.saveEntry(src);
    p.saveEntry({ ...target, headword: 'كِتَابٌ' });
    expect(p.getEntry(src.id)!.relations[0].toText).toBe('كِتَابٌ');
  });

  it('are reported as broken when the target is deleted', () => {
    const target = p.saveEntry(entry('كتاب', 'livre'));
    const src = entry('سفر', 'livre');
    src.relations.push({ id: newId(), type: 'see', toEntryId: target.id, toText: 'كتاب' });
    p.saveEntry(src);
    expect(p.quality().filter((i) => i.kind === 'broken-reference')).toHaveLength(0);
    p.deleteEntry(target.id);
    const broken = p.quality().filter((i) => i.kind === 'broken-reference');
    expect(broken).toHaveLength(1);
    expect(broken[0].detail).toBe('كتاب');
  });
});

describe('search', () => {
  beforeEach(() => {
    p.saveEntry(entry('إِسْلَام', 'islam', { root: 'س ل م' }));
    p.saveEntry(entry('سَلَام', 'paix', { root: 'س ل م' }));
    p.saveEntry(entry('مُسْتَشْفَى', 'hôpital', { root: 'ش ف ي' }));
    p.saveEntry(entry('مَدْرَسَة', 'école', { root: 'د ر س', status: 'approved' }));
  });
  const q = (text: string, scope: 'all' | 'headword' | 'translation' | 'root' = 'all', status: 'all' | 'approved' = 'all') =>
    p.search({ text, scope, status }).map((id) => p.getEntry(id)!.headword);

  it('ignores diacritics and hamza', () => {
    expect(q('اسلام')).toEqual(['إِسْلَام']);
    expect(q('مستشفي')).toEqual(['مُسْتَشْفَى']);
    expect(q('مدرسه')).toEqual(['مَدْرَسَة']);
  });
  it('finds substrings of headwords', () => {
    expect(q('سلام')).toEqual(['إِسْلَام', 'سَلَام']);
  });
  it('searches translations without accents, by prefix', () => {
    expect(q('hopit')).toEqual(['مُسْتَشْفَى']);
    expect(q('Ecole', 'translation')).toEqual(['مَدْرَسَة']);
  });
  it('searches by root in any spelling', () => {
    expect(q('سلم', 'root')).toEqual(['إِسْلَام', 'سَلَام']);
    expect(q('س-ل-م', 'root')).toEqual(['إِسْلَام', 'سَلَام']);
  });
  it('filters by status', () => {
    expect(q('', 'all', 'approved')).toEqual(['مَدْرَسَة']);
  });
  it('survives FTS syntax characters in the query', () => {
    expect(() => q('"a" OR (b*')).not.toThrow();
  });
});

describe('quality report and stats', () => {
  it('detects duplicates unless homonyms are numbered', () => {
    p.saveEntry(entry('عَين', 'œil'));
    const second = p.saveEntry(entry('عين', 'source'));
    expect(p.quality().filter((i) => i.kind === 'duplicate')).toHaveLength(2);
    p.saveEntry({ ...p.getEntry(second.id)!, homonymNo: 2 });
    p.saveEntry({ ...p.getEntry(p.listEntries().find((e) => e.id !== second.id)!.id)!, homonymNo: 1 });
    expect(p.quality().filter((i) => i.kind === 'duplicate')).toHaveLength(0);
  });

  it('detects missing translations per target language', () => {
    p.updateSettings({ ...p.settings, languages: [...p.settings.languages, { code: 'en', role: 'target', position: 2 }] });
    p.saveEntry(entry('باب', 'porte'));
    const issues = p.quality().filter((i) => i.kind === 'missing-translation');
    expect(issues.map((i) => i.detail)).toEqual(['en']);
  });

  it('counts entries by status and chapter', () => {
    p.saveEntry(entry('باب', '', { status: 'approved' }));
    p.saveEntry(entry('بحر'));
    p.saveEntry(entry('أمر'));
    const s = p.stats();
    expect(s.total).toBe(3);
    expect(s.byStatus.approved).toBe(1);
    expect(s.byChapter).toEqual([
      { chapter: 'أ', count: 1, byStatus: { draft: 1, review: 0, approved: 0 } },
      { chapter: 'ب', count: 2, byStatus: { draft: 1, review: 0, approved: 1 } },
    ]);
  });
});

describe('custom fields', () => {
  it('adds and removes user fields', () => {
    const fields = p.listFields();
    p.saveFields([...fields, { id: newId(), key: 'source', labels: { ar: 'المصدر', fr: 'Source', en: 'Source' }, type: 'text',
      options: [], level: 'entry', builtin: false, visible: true, position: 99 }]);
    const added = p.listFields().find((f) => f.key === 'custom_source');
    expect(added).toBeTruthy();
    p.saveFields(fields);
    expect(p.listFields().find((f) => f.key === 'custom_source')).toBeUndefined();
    expect(p.listFields()).toHaveLength(fields.length);
  });
});
