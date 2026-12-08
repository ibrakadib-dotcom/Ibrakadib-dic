/**
 * Fonts available to a book: the families bundled with the app plus the
 * faces imported into the project file (TTF/OTF/WOFF, stored as TTF/OTF).
 */

/** One imported face, as listed to the UI and the print window. */
export interface FontFaceInfo {
  id: string;
  family: string;
  subfamily: string;
  weight: number;
  style: 'normal' | 'italic';
  format: 'ttf' | 'otf';
  embeddable: boolean;
  license: string;
  copyright: string;
  scripts: { arabic: boolean; latin: boolean; african?: boolean };
  size: number;
}

export interface FontFamily {
  family: string;
  bundled: boolean;
  scripts: { arabic: boolean; latin: boolean; african?: boolean };
  /** Imported faces (empty for bundled families). */
  faces: FontFaceInfo[];
}

/** Families shipped with the app (SIL Open Font License). */
export const BUNDLED_FAMILIES: FontFamily[] = [
  { family: 'Amiri', bundled: true, scripts: { arabic: true, latin: true, african: false }, faces: [] },
  { family: 'Scheherazade New', bundled: true, scripts: { arabic: true, latin: true, african: false }, faces: [] },
  { family: 'Noto Naskh Arabic', bundled: true, scripts: { arabic: true, latin: false, african: false }, faces: [] },
  { family: 'Noto Sans Arabic', bundled: true, scripts: { arabic: true, latin: false, african: false }, faces: [] },
  { family: 'Noto Serif', bundled: true, scripts: { arabic: false, latin: true, african: true }, faces: [] },
];

/** Bundled + imported families, imported ones grouped by family name. */
export function availableFamilies(faces: FontFaceInfo[]): FontFamily[] {
  const out = BUNDLED_FAMILIES.map((f) => ({ ...f, faces: [] as FontFaceInfo[] }));
  for (const face of faces) {
    let fam = out.find((f) => f.family.toLowerCase() === face.family.toLowerCase());
    if (!fam) {
      fam = { family: face.family, bundled: false, scripts: { arabic: false, latin: false, african: undefined }, faces: [] };
      out.push(fam);
    }
    fam.faces.push(face);
    fam.scripts = { arabic: fam.scripts.arabic || face.scripts.arabic, latin: fam.scripts.latin || face.scripts.latin,
      african: fam.scripts.african === undefined && face.scripts.african === undefined ? undefined : !!(fam.scripts.african || face.scripts.african) };
  }
  return out;
}

/** CSS font-family value with sensible fallbacks for the script. */
export function fontStack(family: string, script: 'arabic' | 'latin'): string {
  const q = (f: string) => `'${f.replace(/'/g, "\\'")}'`;
  return script === 'arabic'
    ? `${q(family)}, 'Amiri', 'Noto Naskh Arabic', 'Noto Sans Adlam', serif`
    : `${q(family)}, 'Noto Serif', 'Noto Sans Adlam', serif`;
}

/** URL of an imported face (served by the main process). */
export const fontUrl = (id: string) => `lexmedia://font/${encodeURIComponent(id)}`;
