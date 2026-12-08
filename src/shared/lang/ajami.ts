/**
 * Ajami: African languages (here Fula, code «ff-Arab») written in Arabic script.
 *
 * Conventions differ between regions and scholars (Fuuta Jallon, Fuuta Tooro,
 * Maasina, Sokoto, Adamawa…): the same sound may be written with different
 * letters. So the app does not impose a mapping: the keyboard offers the
 * extended Arabic letters with their Unicode names, the vowel signs used in
 * Ajami, and a group of letters the author chooses. Sorting puts each extended
 * letter right after the letter it is derived from (see arabic/collate.ts).
 */

/** Extended Arabic letters used in African, Persian and Urdu writing, with their Unicode names. */
export const AJAMI_LETTERS: [letter: string, name: string][] = [
  ['ٻ', 'beeh'], ['ڀ', 'beheh'], ['ݐ', 'beh with three dots horizontally below'], ['ࢠ', 'beh with small v below'], ['پ', 'peh'],
  ['ٹ', 'tteh'], ['چ', 'tcheh'], ['ڃ', 'nyeh'], ['ڄ', 'dyeh'], ['ݘ', 'hah with three dots pointing upwards below'],
  ['ڈ', 'ddal'], ['ڊ', 'dal with dot below'], ['ڎ', 'dul'], ['ڑ', 'rreh'], ['ڙ', 'reh with four dots above'], ['ژ', 'jeh'],
  ['ڟ', 'tah with three dots above'], ['ڠ', 'ain with three dots above'], ['ݝ', 'ain with two dots above'],
  ['ڤ', 'veh'], ['ڢ', 'feh with dot moved below'], ['ڧ', 'qaf with dot above'], ['ڨ', 'qaf with three dots above'],
  ['گ', 'gaf'], ['ڭ', 'ng'], ['ݣ', 'keheh with three dots above'],
  ['ڽ', 'noon with three dots above'], ['ݧ', 'noon with two dots below'], ['ݨ', 'noon with small tah'], ['ں', 'noon ghunna'],
  ['ۆ', 'oe'], ['ۋ', 've'], ['ې', 'e'], ['ۑ', 'yeh with three dots below'], ['ے', 'yeh barree'],
];

/**
 * Letters of Adamawa Fulfulde Ajami (Cameroon, Nigeria) for the sounds Arabic
 * does not have. ࢡ ࢨ ࢩ were added to Unicode (Arabic Extended-A) for this
 * alphabet; the Unicode charts give their sounds. ɗ is written with ṭāʾ (ط).
 */
export const AJAMI_ADAMAWA: [letter: string, name: string, sound: string][] = [
  ['\u08A1', 'beh with hamza above', 'ɓ'],
  ['\u0637', 'tah', 'ɗ'],
  ['\u08A8', 'yeh with two dots below and hamza above', 'ƴ'],
  ['\u08A9', 'yeh with two dots below and dot above', 'ɲ'],
  // Listed for ŋ in the Nigerian Fulfulde Ajami table; not confirmed for Cameroon.
  ['\u075D', 'ain with two dots above', 'ŋ?'],
];

/**
 * Vowel marks of Adamawa Ajami for the vowels Arabic does not have. Long ē is
 * written ◌ٜ + ى (+ ◌ٰ when not word-final); long ō with و.
 */
export const AJAMI_ADAMAWA_VOWELS: [mark: string, name: string, sound: string][] = [
  ['\u065C', 'vowel sign dot below', 'e'],
  ['\u065B', 'vowel sign inverted small v above', 'o'],
];

/** Vowel signs used in Ajami besides the ordinary harakat (for e, o, long vowels). */
export const AJAMI_VOWEL_SIGNS: [mark: string, name: string][] = [
  ['ٚ', 'vowel sign small v above'], ['ٛ', 'vowel sign inverted small v above'], ['ٜ', 'vowel sign dot below'],
  ['ٖ', 'subscript alef'], ['ٗ', 'inverted damma'],
];

/** Cleanup of a user's custom letter list: unique characters (grapheme by code point), no spaces. */
export function parseCustomLetters(s: string): string[] {
  const out: string[] = [];
  for (const ch of s.normalize('NFC')) {
    if (/\s|,/.test(ch)) continue;
    // A combining mark joins the previous character (ڢ + ◌ٜ …).
    if (/\p{M}/u.test(ch) && out.length) { out[out.length - 1] += ch; continue; }
    out.push(ch);
  }
  return [...new Set(out)];
}
