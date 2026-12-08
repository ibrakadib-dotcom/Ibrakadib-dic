/**
 * Fulfulde / Pular / Pulaar (ISO 639-1 «ff»), Latin orthography.
 *
 * Alphabet (Bamako 1966 / national orthographies of Guinea, Senegal, Mali…):
 *   a b ɓ c d ɗ e f g h i j k l m n ɲ ŋ o p r s t u w y ƴ
 * ɓ ɗ ƴ are implosives, ɲ and ŋ nasals; they are distinct letters with their
 * own place in the dictionary (ɓ after b, ɗ after d, ɲ and ŋ after n, ƴ after y).
 * Regional spellings are folded onto the standard letter for sorting:
 *   ñ (Senegal, Mauritania) = ɲ ;  'y / ’y (Nigeria) = ƴ.
 * Prenasalised consonants (mb, nd, ng, nj) and long vowels (aa, ee…) are written
 * with two letters and sorted as such. q v x z only occur in loanwords and keep
 * their usual places.
 */

export const FF_ALPHABET = ['a', 'b', 'ɓ', 'c', 'd', 'ɗ', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'ɲ', 'ŋ',
  'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'ƴ', 'z'] as const;

/** Letters of Fulfulde beyond ASCII, lower and upper case. */
export const FF_SPECIAL: [lower: string, upper: string][] = [['ɓ', 'Ɓ'], ['ɗ', 'Ɗ'], ['ɲ', 'Ɲ'], ['ŋ', 'Ŋ'], ['ƴ', 'Ƴ'], ['ñ', 'Ñ']];

/** Map regional spellings onto the standard letters before sorting. */
export function ffStandardize(s: string): string {
  return s.normalize('NFC')
    .replace(/ñ/g, 'ɲ').replace(/Ñ/g, 'Ɲ')
    .replace(/['’ʼ]y/g, 'ƴ').replace(/['’ʼ]Y/g, 'Ƴ');
}

/**
 * Typing on an ordinary keyboard: «;» typed right after a letter turns it into
 * its Fulfulde variant, and typed again moves to the next one:
 *   b; → ɓ   d; → ɗ   y; → ƴ   n; → ɲ   n;; → ŋ   n;;; → ñ
 * After the last variant, «;» gives back the plain letter followed by «;»,
 * so a real semicolon can always be typed.
 * Returns the text that replaces the previous character, or null when «;» is
 * just a semicolon.
 */
const CYCLES: string[][] = [['b', 'ɓ'], ['d', 'ɗ'], ['y', 'ƴ'], ['n', 'ɲ', 'ŋ', 'ñ']];
const NEXT = new Map<string, string>();
for (const c of CYCLES) {
  for (const up of [false, true]) {
    const cc = up ? c.map((x) => x.toUpperCase()) : c;
    cc.forEach((ch, i) => NEXT.set(ch, i + 1 < cc.length ? cc[i + 1] : `${cc[0]};`));
  }
}
export function ffPostfix(prev: string): string | null {
  return NEXT.get(prev) ?? null;
}

/** The «;» combinations, for help texts. */
export const FF_POSTFIX_HELP: [keys: string, result: string][] = [
  ['b ;', 'ɓ'], ['d ;', 'ɗ'], ['y ;', 'ƴ'], ['n ;', 'ɲ'], ['n ; ;', 'ŋ'], ['n ; ; ;', 'ñ'],
];

/** Script a Fulfulde language code is written in ('ff', 'ff-Latn' → Latn). Null when the code is not Fulfulde. */
export function ffScript(code: string): 'Latn' | 'Adlm' | 'Arab' | null {
  const [base, ...rest] = code.split('-');
  if (base.toLowerCase() !== 'ff') return null;
  const s = rest.find((p) => /^[A-Za-z]{4}$/.test(p))?.toLowerCase();
  return s === 'adlm' ? 'Adlm' : s === 'arab' ? 'Arab' : 'Latn';
}

/** Instruction given to AI models writing Fulfulde, per script. */
export const FF_AI_NOTES: Record<'Latn' | 'Adlm' | 'Arab', string> = {
  Latn: 'Write Fula (Fulfulde/Pular) in the standard Latin orthography with the letters ɓ ɗ ɲ ŋ ƴ '
    + '(not b\' d\' ny ng \'y), long vowels doubled (aa ee ii oo uu) and geminate consonants doubled; never use Ajami or Adlam script there.',
  Adlm: 'Write Fula (Fulfulde/Pular) marked ff-Adlm in the Adlam script (𞤀𞤣𞤤𞤢𞤥, right to left): small letters except at the start '
    + 'of sentences and names, long vowels with the lengthener (𞤢𞥄, 𞤫𞥅…), geminate consonants with 𞥆, Adlam punctuation ⹁ ⁏ ؟ and digits 𞥑𞥒𞥓.',
  Arab: 'Write Fula (Fulfulde/Pular) marked ff-Arab in Ajami (Arabic script) with full vowel marks (tashkil), '
    + 'following the spelling already used in the entry; do not transliterate into Latin.',
};

/** Fula notes for the languages of a dictionary (one per script used). */
export function ffAiNotes(codes: string[]): string[] {
  return [...new Set(codes.map(ffScript).filter((x): x is 'Latn' | 'Adlm' | 'Arab' => !!x))].map((s) => FF_AI_NOTES[s]);
}
