/** Built-in cover templates: a design plus a colour palette and fonts. */
import type { CoverDesign, CoverSettings } from '../layout/cover';

type L3 = { ar: string; fr: string; en: string };

export interface CoverTemplate {
  id: string;
  name: L3;
  design: CoverDesign;
  colors: CoverSettings['colors'];
  fonts: CoverSettings['fonts'];
}

export const COVER_TEMPLATES: CoverTemplate[] = [
  { id: 'heritage-frame', name: { ar: 'إطار تراثي', fr: 'Cadre patrimonial', en: 'Heritage frame' }, design: 'frame',
    colors: { bg: '#5b2c16', fg: '#f6ead2', accent: '#d4a857' }, fonts: { title: 'Amiri', text: 'Amiri' } },
  { id: 'royal-band', name: { ar: 'شريط ملكي', fr: 'Bandeau royal', en: 'Royal band' }, design: 'band',
    colors: { bg: '#14213d', fg: '#ffffff', accent: '#b08d3c' }, fonts: { title: 'Scheherazade New', text: 'Noto Naskh Arabic' } },
  { id: 'two-tone', name: { ar: 'لونان', fr: 'Bicolore', en: 'Two-tone' }, design: 'split',
    colors: { bg: '#f3efe6', fg: '#1d3557', accent: '#1d3557' }, fonts: { title: 'Noto Naskh Arabic', text: 'Noto Naskh Arabic' } },
  { id: 'arabesque', name: { ar: 'زخرفة هندسية', fr: 'Arabesque', en: 'Arabesque' }, design: 'geometric',
    colors: { bg: '#0f4c5c', fg: '#ffffff', accent: '#e3b23c' }, fonts: { title: 'Amiri', text: 'Amiri' } },
  { id: 'big-letter', name: { ar: 'الحرف الكبير', fr: 'Grande lettre', en: 'Big letter' }, design: 'letter',
    colors: { bg: '#fdfaf3', fg: '#2b2b2b', accent: '#b5651d' }, fonts: { title: 'Amiri', text: 'Noto Naskh Arabic' } },
  { id: 'photo', name: { ar: 'صورة كاملة', fr: 'Photo pleine page', en: 'Full photo' }, design: 'photo',
    colors: { bg: '#2f3e46', fg: '#ffffff', accent: '#ffd166' }, fonts: { title: 'Noto Sans Arabic', text: 'Noto Sans Arabic' } },
  { id: 'minimal', name: { ar: 'بسيط', fr: 'Minimal', en: 'Minimal' }, design: 'minimal',
    colors: { bg: '#ffffff', fg: '#111111', accent: '#888888' }, fonts: { title: 'Scheherazade New', text: 'Noto Naskh Arabic' } },
  { id: 'stripes', name: { ar: 'خطوط مائلة', fr: 'Rayures', en: 'Stripes' }, design: 'stripes',
    colors: { bg: '#c1121f', fg: '#ffffff', accent: '#fdf0d5' }, fonts: { title: 'Noto Sans Arabic', text: 'Noto Sans Arabic' } },
  { id: 'arch', name: { ar: 'محراب', fr: 'Arche', en: 'Arch' }, design: 'arch',
    colors: { bg: '#264653', fg: '#f1faee', accent: '#e9c46a' }, fonts: { title: 'Amiri', text: 'Amiri' } },
  { id: 'sunset', name: { ar: 'تدرّج', fr: 'Dégradé', en: 'Gradient' }, design: 'gradient',
    colors: { bg: '#3a0ca3', fg: '#ffffff', accent: '#f72585' }, fonts: { title: 'Noto Sans Arabic', text: 'Noto Sans Arabic' } },
  { id: 'academic', name: { ar: 'جامعي', fr: 'Universitaire', en: 'Academic' }, design: 'academic',
    colors: { bg: '#f7f7f2', fg: '#1b263b', accent: '#7b2d26' }, fonts: { title: 'Scheherazade New', text: 'Noto Serif' } },
  { id: 'corners', name: { ar: 'زوايا', fr: 'Coins', en: 'Corners' }, design: 'corner',
    colors: { bg: '#1b4332', fg: '#ffffff', accent: '#95d5b2' }, fonts: { title: 'Amiri', text: 'Noto Naskh Arabic' } },
];

/** Apply a template's look, keeping the texts, image and print settings. */
export function applyCoverTemplate(c: CoverSettings, t: CoverTemplate): CoverSettings {
  return { ...c, template: t.id, design: t.design, colors: { ...t.colors }, fonts: { ...t.fonts } };
}
