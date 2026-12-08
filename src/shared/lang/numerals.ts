/** Number formatting for page and sense numbering. */

export type NumeralStyle = 'western' | 'arabic-indic' | 'adlam' | 'roman' | 'roman-upper' | 'abjad';

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

export function toArabicIndic(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => ARABIC_INDIC[Number(d)]);
}

/** Adlam digits (𞥐…𞥙), written left to right inside right-to-left text like Arabic digits. */
export function toAdlamDigits(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => String.fromCodePoint(0x1e950 + Number(d)));
}

export function toRoman(n: number): string {
  if (n <= 0 || n >= 4000) return String(n);
  const table: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
    [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let out = '';
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}

/** Abjad numerals (أبجد هوز) as used for front-matter pages in Arabic books. */
export function toAbjad(n: number): string {
  if (n <= 0 || n >= 2000) return String(n);
  const units = ['', 'أ', 'ب', 'ج', 'د', 'ه', 'و', 'ز', 'ح', 'ط'];
  const tens = ['', 'ي', 'ك', 'ل', 'م', 'ن', 'س', 'ع', 'ف', 'ص'];
  const hundreds = ['', 'ق', 'ر', 'ش', 'ت', 'ث', 'خ', 'ذ', 'ض', 'ظ'];
  const th = n >= 1000 ? 'غ' : '';
  const r = n % 1000;
  const out = th + hundreds[Math.floor(r / 100)] + tens[Math.floor((r % 100) / 10)] + units[r % 10];
  // a lone ه is written هـ so it is not mistaken for a pronoun
  return out === 'ه' ? 'هـ' : out;
}

export function formatNumber(n: number, style: NumeralStyle): string {
  switch (style) {
    case 'arabic-indic': return toArabicIndic(n);
    case 'adlam': return toAdlamDigits(n);
    case 'roman': return toRoman(n);
    case 'roman-upper': return toRoman(n).toUpperCase();
    case 'abjad': return toAbjad(n);
    default: return String(n);
  }
}
