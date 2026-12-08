/**
 * Minimal OpenType/TrueType ("sfnt") reader for imported fonts:
 * family and style names, weight, italic flag, embedding permissions,
 * licence text and character coverage (cmap formats 4 and 12).
 * Also converts WOFF 1.0 to a plain sfnt (WOFF 2.0 needs Brotli + glyph
 * transforms and is rejected with a clear message).
 *
 * Pure TypeScript over DataView so it runs in the main process and in tests.
 */

export interface SfntInfo {
  family: string;
  subfamily: string;
  fullName: string;
  /** usWeightClass from OS/2 (100–900). */
  weight: number;
  italic: boolean;
  format: 'ttf' | 'otf';
  /** OS/2 fsType: 0 installable, 2 restricted, 4 preview & print, 8 editable. */
  fsType: number;
  /** May the font be embedded in PDF/Word files we produce? */
  embeddable: boolean;
  license: string;
  copyright: string;
  /** Number of mapped code points. */
  glyphCount: number;
  /**
   * african: the extra letters of Fulfulde and other African Latin alphabets (ɓ ɗ ŋ ɲ ƴ);
   * ajami: the Arabic letters encoded for Adamawa Fulfulde (ࢡ ࢨ ࢩ).
   */
  scripts: { arabic: boolean; latin: boolean; african: boolean; ajami: boolean };
}

export class FontError extends Error {
  constructor(public code: 'woff2' | 'invalid' | 'collection', message: string) { super(message); }
}

interface Table { offset: number; length: number }

function tables(dv: DataView): Map<string, Table> {
  const n = dv.getUint16(4);
  const out = new Map<string, Table>();
  for (let i = 0; i < n; i++) {
    const p = 12 + i * 16;
    if (p + 16 > dv.byteLength) throw new FontError('invalid', 'Truncated table directory');
    const tag = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
    out.set(tag, { offset: dv.getUint32(p + 8), length: dv.getUint32(p + 12) });
  }
  return out;
}

const sig = (dv: DataView) => dv.byteLength >= 4 ? dv.getUint32(0) : 0;
const SIG = { ttf: 0x00010000, otto: 0x4f54544f, true: 0x74727565, woff: 0x774f4646, woff2: 0x774f4632, ttcf: 0x74746366 };

export function fontKind(data: Uint8Array): 'ttf' | 'otf' | 'woff' | 'woff2' | 'ttc' | null {
  const s = sig(new DataView(data.buffer, data.byteOffset, data.byteLength));
  if (s === SIG.ttf || s === SIG.true) return 'ttf';
  if (s === SIG.otto) return 'otf';
  if (s === SIG.woff) return 'woff';
  if (s === SIG.woff2) return 'woff2';
  if (s === SIG.ttcf) return 'ttc';
  return null;
}

/**
 * WOFF 1.0 → sfnt. `inflate` is zlib decompression (node:zlib inflateSync in
 * the main process); tables stored uncompressed are copied as they are.
 */
export function woffToSfnt(data: Uint8Array, inflate: (d: Uint8Array) => Uint8Array): Uint8Array {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (dv.getUint32(0) !== SIG.woff) throw new FontError('invalid', 'Not a WOFF file');
  const flavor = dv.getUint32(4);
  const numTables = dv.getUint16(12);
  const entries: { tag: number; data: Uint8Array; checksum: number }[] = [];
  for (let i = 0; i < numTables; i++) {
    const p = 44 + i * 20;
    const tag = dv.getUint32(p);
    const offset = dv.getUint32(p + 4);
    const compLength = dv.getUint32(p + 8);
    const origLength = dv.getUint32(p + 12);
    const checksum = dv.getUint32(p + 16);
    const raw = data.subarray(offset, offset + compLength);
    const tableData = compLength < origLength ? inflate(raw) : raw;
    if (tableData.length !== origLength) throw new FontError('invalid', 'Corrupt WOFF table');
    entries.push({ tag, data: tableData, checksum });
  }
  // sfnt header + directory, tables 4-byte aligned.
  const headerLen = 12 + numTables * 16;
  let size = headerLen;
  for (const e of entries) size += (e.data.length + 3) & ~3;
  const out = new Uint8Array(size);
  const o = new DataView(out.buffer);
  let es = 0;
  while ((1 << (es + 1)) <= numTables) es++;
  const searchRange = (1 << es) * 16;
  o.setUint32(0, flavor);
  o.setUint16(4, numTables);
  o.setUint16(6, searchRange);
  o.setUint16(8, es);
  o.setUint16(10, numTables * 16 - searchRange);
  let pos = headerLen;
  entries.sort((a, b) => a.tag - b.tag).forEach((e, i) => {
    const p = 12 + i * 16;
    o.setUint32(p, e.tag);
    o.setUint32(p + 4, e.checksum);
    o.setUint32(p + 8, pos);
    o.setUint32(p + 12, e.data.length);
    out.set(e.data, pos);
    pos += (e.data.length + 3) & ~3;
  });
  return out;
}

/** Decode a 'name' table record (UTF-16BE for Windows/Unicode platforms, Latin-1 for Mac Roman). */
function readNames(dv: DataView, t: Table): Map<number, string> {
  const count = dv.getUint16(t.offset + 2);
  const strOff = t.offset + dv.getUint16(t.offset + 4);
  const best = new Map<number, { score: number; text: string }>();
  for (let i = 0; i < count; i++) {
    const p = t.offset + 6 + i * 12;
    const platform = dv.getUint16(p);
    const encoding = dv.getUint16(p + 2);
    const language = dv.getUint16(p + 4);
    const nameId = dv.getUint16(p + 6);
    const len = dv.getUint16(p + 8);
    const off = strOff + dv.getUint16(p + 10);
    let text = '';
    if (platform === 3 || platform === 0) {
      for (let k = 0; k + 1 < len; k += 2) text += String.fromCharCode(dv.getUint16(off + k));
    } else if (platform === 1 && encoding === 0) {
      for (let k = 0; k < len; k++) text += String.fromCharCode(dv.getUint8(off + k));
    } else continue;
    // Prefer Windows English (US), then any Windows, then Unicode, then Mac.
    const score = platform === 3 ? (language === 0x409 ? 4 : 3) : platform === 0 ? 2 : 1;
    const prev = best.get(nameId);
    if (!prev || score > prev.score) best.set(nameId, { score, text: text.trim() });
  }
  return new Map([...best].map(([k, v]) => [k, v.text]));
}

/** Code-point lookup built from the best Unicode cmap subtable. */
export type Cmap = (cp: number) => boolean;

function readCmap(dv: DataView, t: Table): { has: Cmap; count: number } {
  const n = dv.getUint16(t.offset + 2);
  let fmt12 = -1;
  let fmt4 = -1;
  for (let i = 0; i < n; i++) {
    const p = t.offset + 4 + i * 8;
    const platform = dv.getUint16(p);
    const encoding = dv.getUint16(p + 2);
    const sub = t.offset + dv.getUint32(p + 4);
    const format = dv.getUint16(sub);
    if (format === 12 && (platform === 3 && encoding === 10 || platform === 0)) fmt12 = sub;
    if (format === 4 && (platform === 3 && encoding === 1 || platform === 0)) fmt4 = sub;
  }
  const ranges: [number, number][] = [];
  if (fmt12 >= 0) {
    const groups = dv.getUint32(fmt12 + 12);
    for (let g = 0; g < groups; g++) {
      const p = fmt12 + 16 + g * 12;
      ranges.push([dv.getUint32(p), dv.getUint32(p + 4)]);
    }
  } else if (fmt4 >= 0) {
    const segX2 = dv.getUint16(fmt4 + 6);
    const ends = fmt4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const rangeOffs = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = dv.getUint16(ends + s * 2);
      const start = dv.getUint16(starts + s * 2);
      if (start === 0xffff) continue;
      const delta = dv.getUint16(deltas + s * 2);
      const ro = dv.getUint16(rangeOffs + s * 2);
      if (ro === 0) {
        // Every code point of the segment maps to (cp + delta) mod 65536.
        void delta;
        ranges.push([start, end]);
      } else {
        // Glyph ids come from the glyphIdArray: check each code point.
        let runStart = -1;
        for (let cp = start; cp <= end; cp++) {
          const addr = rangeOffs + s * 2 + ro + (cp - start) * 2;
          const gid = addr + 2 <= dv.byteLength ? dv.getUint16(addr) : 0;
          if (gid !== 0) { if (runStart < 0) runStart = cp; }
          else if (runStart >= 0) { ranges.push([runStart, cp - 1]); runStart = -1; }
        }
        if (runStart >= 0) ranges.push([runStart, end]);
      }
    }
  } else {
    throw new FontError('invalid', 'No Unicode character map');
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const count = ranges.reduce((s, [a, b]) => s + (b - a + 1), 0);
  const has: Cmap = (cp) => {
    let lo = 0;
    let hi = ranges.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cp < ranges[mid][0]) hi = mid - 1;
      else if (cp > ranges[mid][1]) lo = mid + 1;
      else return true;
    }
    return false;
  };
  return { has, count };
}

function open(data: Uint8Array): { dv: DataView; t: Map<string, Table> } {
  const kind = fontKind(data);
  if (kind === 'woff2') throw new FontError('woff2', 'WOFF2 fonts are not supported; import the TTF or OTF file');
  if (kind === 'ttc') throw new FontError('collection', 'Font collections (.ttc) are not supported; import a single TTF or OTF');
  if (kind !== 'ttf' && kind !== 'otf') throw new FontError('invalid', 'Not a TrueType/OpenType font');
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { dv, t: tables(dv) };
}

/** Code points a font must have to set Arabic / Latin dictionary text. */
const ARABIC_CORE = [0x0627, 0x0628, 0x062a, 0x062c, 0x062d, 0x0633, 0x0639, 0x0642, 0x0643, 0x0644, 0x0645, 0x0646, 0x0647, 0x0648, 0x064a];
const LATIN_CORE = [0x41, 0x5a, 0x61, 0x7a, 0x30, 0x39];
/** ɓ ɗ ŋ ɲ ƴ and their capitals. */
export const AFRICAN_CORE = [0x253, 0x257, 0x14b, 0x272, 0x1b4, 0x181, 0x18a, 0x14a, 0x19d, 0x1b3];
/** ࢡ ࢨ ࢩ: Arabic letters of Adamawa Fulfulde Ajami. */
export const AJAMI_CORE = [0x08a1, 0x08a8, 0x08a9];

export function readFontInfo(data: Uint8Array): SfntInfo {
  const { dv, t } = open(data);
  const nameT = t.get('name');
  const os2 = t.get('OS/2');
  const cmapT = t.get('cmap');
  if (!nameT || !cmapT) throw new FontError('invalid', 'Missing name or cmap table');
  const names = readNames(dv, nameT);
  const { has, count } = readCmap(dv, cmapT);
  // Typographic family/subfamily (16/17) win over the legacy ones (1/2).
  const family = names.get(16) || names.get(1) || 'Unnamed';
  const subfamily = names.get(17) || names.get(2) || 'Regular';
  let weight = 400;
  let italic = /italic|oblique/i.test(subfamily);
  let fsType = 0;
  if (os2) {
    fsType = dv.getUint16(os2.offset + 8);
    weight = dv.getUint16(os2.offset + 4) || 400;
    const fsSelection = dv.getUint16(os2.offset + 62);
    italic = italic || (fsSelection & 1) === 1;
  } else if (/bold/i.test(subfamily)) weight = 700;
  // Bits 1 (restricted) without 2/3 forbid embedding; 0x0200 = bitmap only.
  const restricted = (fsType & 0x000f) === 0x0002 || (fsType & 0x0200) !== 0;
  return {
    family, subfamily, fullName: names.get(4) || `${family} ${subfamily}`,
    weight: Math.min(900, Math.max(100, Math.round(weight / 100) * 100)),
    italic,
    format: sig(dv) === SIG.otto ? 'otf' : 'ttf',
    fsType,
    embeddable: !restricted,
    license: names.get(13) || '',
    copyright: names.get(0) || '',
    glyphCount: count,
    scripts: { arabic: ARABIC_CORE.every(has), latin: LATIN_CORE.every(has), african: AFRICAN_CORE.every(has), ajami: AJAMI_CORE.every(has) },
  };
}

/** Characters of `text` the font cannot display (spaces and controls ignored). */
export function missingChars(data: Uint8Array, text: string): string[] {
  const { dv, t } = open(data);
  const cmapT = t.get('cmap');
  if (!cmapT) return [];
  const { has } = readCmap(dv, cmapT);
  const out = new Set<string>();
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp <= 0x20 || (cp >= 0x200b && cp <= 0x200f) || cp === 0x2028 || cp === 0x2029 || cp === 0xfeff) continue;
    if (!has(cp)) out.add(ch);
  }
  return [...out];
}
