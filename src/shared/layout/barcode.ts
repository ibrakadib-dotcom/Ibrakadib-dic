/**
 * EAN-13 barcode (the "Bookland" barcode printed on back covers) as SVG,
 * from an ISBN-13 or ISBN-10.
 */
import { isValidIsbn } from './settings';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((c) => [...c].map((b) => (b === '1' ? '0' : '1')).join(''));
const G = R.map((c) => [...c].reverse().join(''));
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** 13 digits of the EAN for an ISBN, or null when the ISBN is invalid. */
export function isbnToEan13(isbn: string): string | null {
  if (!isValidIsbn(isbn)) return null;
  const s = isbn.replace(/[\s-]/g, '').toUpperCase();
  if (s.length === 13) return s;
  const body = `978${s.slice(0, 9)}`;
  const sum = [...body].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return body + String((10 - (sum % 10)) % 10);
}

/** The 95 modules (1 = bar) of an EAN-13 code. */
export function ean13Modules(ean: string): string {
  if (!/^\d{13}$/.test(ean)) throw new Error('EAN-13 needs 13 digits');
  const d = [...ean].map(Number);
  const parity = PARITY[d[0]];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (parity[i - 1] === 'L' ? L : G)[d[i]];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  return bits + '101';
}

/** SVG of the barcode with the human-readable digits and "ISBN …" above it. */
export function ean13Svg(ean: string): string {
  const bits = ean13Modules(ean);
  const quietL = 11;
  const W = quietL + 95 + 7;
  const barH = 60;
  const guard = (i: number) => i < 3 || (i >= 45 && i < 50) || i >= 92;
  let rects = '';
  for (let i = 0; i < 95; i++) {
    if (bits[i] !== '1') continue;
    rects += `<rect x="${quietL + i}" y="12" width="1" height="${guard(i) ? barH + 5 : barH}"/>`;
  }
  const isbn = `ISBN ${ean.slice(0, 3)}-${ean.slice(3, 12)}-${ean[12]}`;
  const txt = (x: number, s: string, anchor = 'middle') =>
    `<text x="${x}" y="${12 + barH + 9}" text-anchor="${anchor}">${s}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${12 + barH + 11}" font-family="'Noto Serif', serif" font-size="9" fill="#000" direction="ltr">`
    + `<text x="${W / 2}" y="8" text-anchor="middle" font-size="7.5">${isbn}</text>${rects}`
    + txt(quietL - 2, ean[0], 'end') + txt(quietL + 3 + 21, ean.slice(1, 7)) + txt(quietL + 50 + 21, ean.slice(7)) + '</svg>';
}
