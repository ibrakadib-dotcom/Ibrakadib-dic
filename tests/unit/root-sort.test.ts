import { describe, expect, it } from 'vitest';
import { formatRoot, isValidRoot, normalizeRoot, rootChapter, rootSortKey } from '@shared/lang/arabic/root';

describe('root normalization', () => {
  it('accepts several spellings', () => {
    for (const r of ['كتب', 'ك ت ب', 'ك-ت-ب', 'ك.ت.ب', 'كَتَبَ']) expect(normalizeRoot(r)).toBe('كتب');
  });
  it('folds every hamza form to ء', () => {
    expect(normalizeRoot('س أ ل')).toBe('سءل');
    expect(normalizeRoot('ب ئ ر')).toBe('بءر');
    expect(normalizeRoot('أمر')).toBe('ءمر');
  });
  it('formats roots with spaces, keeping hamza as typed', () => {
    expect(formatRoot('كتب')).toBe('ك ت ب');
    expect(formatRoot('أ-م-ر')).toBe('أ م ر');
  });
  it('validates roots', () => {
    expect(isValidRoot('ك ت ب')).toBe(true);
    expect(isValidRoot('د ح ر ج')).toBe(true);
    expect(isValidRoot('ك')).toBe(false);
    expect(isValidRoot('abc')).toBe(false);
  });
  it('gives the chapter letter of a root', () => {
    expect(rootChapter('ءمر')).toBe('أ');
    expect(rootChapter('كتب')).toBe('ك');
    expect(rootChapter('')).toBe('#');
  });
});

describe('root order', () => {
  type E = { headword: string; root: string | null };
  const order = (entries: E[]) =>
    [...entries]
      .sort((a, b) => (rootSortKey(a.root, a.headword) < rootSortKey(b.root, b.headword) ? -1 : 1))
      .map((e) => e.headword);

  it('groups by root, then orders by headword inside the root', () => {
    const entries: E[] = [
      { headword: 'مَكْتَبَة', root: 'ك ت ب' },
      { headword: 'كَبِير', root: 'ك ب ر' },
      { headword: 'كاتِب', root: 'كتب' },
      { headword: 'كَتَبَ', root: 'كتب' },
      { headword: 'تَكْبِير', root: 'كبر' },
    ];
    expect(order(entries)).toEqual(['تَكْبِير', 'كَبِير', 'كاتِب', 'كَتَبَ', 'مَكْتَبَة']);
  });

  it('files hamzated roots at the head of alif, and rootless entries last', () => {
    const entries: E[] = [
      { headword: 'بلا جذر', root: null },
      { headword: 'أَمِير', root: 'أ م ر' },
      { headword: 'بَاب', root: 'ب و ب' },
      { headword: 'أَمْن', root: 'أ م ن' },
    ];
    expect(order(entries)).toEqual(['أَمِير', 'أَمْن', 'بَاب', 'بلا جذر']);
  });

  it('puts shorter roots before longer roots with the same start', () => {
    const entries: E[] = [
      { headword: 'دَحْرَجَ', root: 'د ح ر ج' },
      { headword: 'دَحَرَ', root: 'د ح ر' },
    ];
    expect(order(entries)).toEqual(['دَحَرَ', 'دَحْرَجَ']);
  });
});
