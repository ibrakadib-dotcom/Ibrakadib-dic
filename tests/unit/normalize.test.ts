import { describe, expect, it } from 'vitest';
import { normalizeArabic, stripArticle, stripDiacritics } from '@shared/lang/arabic/normalize';
import { entryChapter, entrySortKey, searchNormalize } from '@shared/lang/sortKey';
import { formatNumber } from '@shared/lang/numerals';

describe('Arabic normalization', () => {
  it('strips diacritics and tatweel', () => {
    expect(stripDiacritics('كِتَابٌ')).toBe('كتاب');
    expect(stripDiacritics('الرَّحْمٰن')).toBe('الرحمن');
    expect(stripDiacritics('كـــتـاب')).toBe('كتاب');
  });
  it('folds hamza carriers, alif maqsura and ta marbuta for search', () => {
    expect(normalizeArabic('إسْلام')).toBe('اسلام');
    expect(normalizeArabic('آمن')).toBe('امن');
    expect(normalizeArabic('مسؤول')).toBe('مسوول');
    expect(normalizeArabic('مستشفى')).toBe('مستشفي');
    expect(normalizeArabic('مدرسة')).toBe('مدرسه');
  });
  it('strips the article only when a word remains', () => {
    expect(stripArticle('الكتاب')).toBe('كتاب');
    expect(stripArticle('ٱلْكِتَابُ')).toBe('كِتَابُ');
    expect(stripArticle('الم')).toBe('الم');
    expect(stripArticle('ألم')).toBe('ألم');
  });
});

describe('searchNormalize', () => {
  it('matches across diacritics and hamza in Arabic', () => {
    expect(searchNormalize('الإسْلامُ')).toBe(searchNormalize('الاسلام'));
  });
  it('matches across accents and case in Latin scripts', () => {
    expect(searchNormalize('Été')).toBe('ete');
  });
});

describe('entry sort keys', () => {
  const ar = { lang: 'ar', sortMode: 'alphabetical' as const, ignoreArticle: true };
  it('honours a manual «sort as» override', () => {
    const a = entrySortKey({ headword: 'الله', sortAs: 'إله' }, ar);
    expect(a.startsWith(entrySortKey({ headword: 'إله' }, ar).split('\u0001')[0])).toBe(true);
  });
  it('gives the chapter in root mode from the root', () => {
    expect(entryChapter({ headword: 'مكتبة', root: 'ك ت ب' }, { ...ar, sortMode: 'root' })).toBe('ك');
  });
  it('gives Latin chapters for French headwords', () => {
    expect(entryChapter({ headword: 'École' }, { lang: 'fr', sortMode: 'alphabetical' })).toBe('E');
    expect(entryChapter({ headword: 'œuvre' }, { lang: 'fr', sortMode: 'alphabetical' })).toBe('O');
  });
});

describe('numerals', () => {
  it('formats in every style', () => {
    expect(formatNumber(42, 'arabic-indic')).toBe('٤٢');
    expect(formatNumber(14, 'roman')).toBe('xiv');
    expect(formatNumber(1994, 'roman-upper')).toBe('MCMXCIV');
    expect(formatNumber(15, 'abjad')).toBe('يه');
    expect(formatNumber(7, 'western')).toBe('7');
  });
});
