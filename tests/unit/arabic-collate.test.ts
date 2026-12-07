import { describe, expect, it } from 'vitest';
import { arabicChapter, arabicSortKey, compareArabic, type ArabicCollateOptions } from '@shared/lang/arabic/collate';

/** Sort a list with the Arabic collation and return it. */
const sorted = (words: string[], opts: ArabicCollateOptions = {}) =>
  [...words].sort((a, b) => compareArabic(a, b, opts));

/** Assert that `words` is already in dictionary order. */
const expectOrder = (words: string[], opts: ArabicCollateOptions = {}) =>
  expect(sorted([...words].reverse(), opts)).toEqual(words);

describe('Arabic alphabetical order', () => {
  it('follows the 28-letter dictionary alphabet', () => {
    expectOrder(['أب', 'باب', 'تاج', 'ثوب', 'جمل', 'حبر', 'خبز', 'دار', 'ذهب', 'رأس', 'زيت',
      'سمك', 'شمس', 'صبر', 'ضوء', 'طير', 'ظل', 'عين', 'غيم', 'فم', 'قلم', 'كتب', 'لون',
      'ماء', 'نور', 'هواء', 'ورد', 'يد']);
  });

  it('ignores diacritics at the primary level', () => {
    expectOrder(['كِتَاب', 'كَتَبَ', 'كُتُب', 'كَتِيبَة']);
    expect(compareArabic('كِتابٌ', 'كتاب')).not.toBe(0); // deterministic, not equal
    expect(Math.sign(compareArabic('كِتابٌ', 'كتب'))).toBe(-1);
  });

  it('orders words that differ only in diacritics: unmarked < fatha < … < shadda', () => {
    expectOrder(['علم', 'عَلِمَ', 'عَلَّمَ']);
    expectOrder(['حَبّ', 'حُبّ', 'حِبّ']);
  });

  it('files hamza on alif under alif (أ إ آ ا)', () => {
    expectOrder(['إمام', 'أمر', 'امرأة', 'آمن']);
    expect(arabicChapter('أمر')).toBe('أ');
    expect(arabicChapter('إمام')).toBe('أ');
    expect(arabicChapter('آمن')).toBe('أ');
  });

  it('files medial hamza under its carrier (ؤ → و, ئ → ي)', () => {
    expectOrder(['سواد', 'سؤال', 'سوق']);
    expectOrder(['بير', 'بئر', 'بيع']);
  });

  it('can file every hamza under alif (hamzaMode: alif)', () => {
    const opts: ArabicCollateOptions = { hamzaMode: 'alif' };
    // سؤال → س ا ا ل, which precedes سأم → س ا م
    expectOrder(['سؤال', 'سأم', 'سئم', 'سبب'], opts);
  });

  it('places plain alif before the hamza variants of the same word', () => {
    expectOrder(['امر', 'أمر', 'إمر', 'آمر']);
  });

  it('treats alif maqsura as yeh and ta marbuta as ta by default', () => {
    expectOrder(['مستشفي', 'مستشفى']);
    expectOrder(['مدرست', 'مدرسة', 'مدرسته']);
  });

  it('can treat ta marbuta as ha', () => {
    expectOrder(['شجره', 'شجرة', 'شجرت'].reverse().sort((a, b) => compareArabic(a, b, { taMarbuta: 'ha' })), { taMarbuta: 'ha' });
    expect(Math.sign(compareArabic('شجرة', 'شجرت', { taMarbuta: 'ha' }))).toBe(1);
  });

  it('ignores tatweel', () => {
    expect(arabicSortKey('كـتـاب').split('\u0001')[0]).toBe(arabicSortKey('كتاب').split('\u0001')[0]);
  });

  it('sorts word by word: a space comes before any letter', () => {
    expectOrder(['عين', 'عين ماء', 'عينان']);
  });

  it('keeps Arabic before Latin and digits before letters', () => {
    expectOrder(['3 أبعاد', 'أب', 'يد', 'DNA']);
  });

  it('handles Arabic-Indic digits like ASCII digits', () => {
    expect(arabicSortKey('٣ أبعاد').split('\u0001')[0]).toBe(arabicSortKey('3 أبعاد').split('\u0001')[0]);
  });
});

describe('ignoring the definite article «ال»', () => {
  const opts = { ignoreArticle: true };

  it('files الكتاب under ك', () => {
    expect(arabicChapter('الكتاب', opts)).toBe('ك');
    expect(arabicChapter('الكتاب')).toBe('أ');
  });

  it('orders article-bearing headwords by the word itself', () => {
    expectOrder(['البحر', 'جبل', 'الشَّمْس', 'القمر'], opts);
  });

  it('handles diacritics and alif wasla on the article', () => {
    expect(arabicChapter('ٱلْقَمَر', opts)).toBe('ق');
    expect(arabicChapter('الشَّمْسُ', opts)).toBe('ش');
  });

  it('does not strip when too little would remain', () => {
    expect(arabicChapter('الم', opts)).toBe('أ');
  });

  it('places the bare word before its article form', () => {
    expectOrder(['قمر', 'القمر', 'قمري'], opts);
  });
});
