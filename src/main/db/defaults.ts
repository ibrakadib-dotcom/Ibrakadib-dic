/** Built-in optional fields and default project settings. */
import type { FieldDef, ProjectSettings } from '@shared/types';

type Builtin = Omit<FieldDef, 'id' | 'builtin' | 'visible' | 'position'> & { visible?: boolean };

/**
 * Select options are stored as stable codes; the UI and (later) the printed
 * abbreviation table translate them. User-added options are stored verbatim.
 */
export const BUILTIN_FIELDS: Builtin[] = [
  { key: 'pattern', type: 'text', level: 'entry', options: [], labels: { ar: 'الوزن / الصيغة', fr: 'Schème', en: 'Pattern' } },
  { key: 'pos', type: 'select', level: 'entry', labels: { ar: 'نوع الكلمة', fr: 'Catégorie', en: 'Part of speech' },
    options: ['noun', 'verb', 'adj', 'adv', 'prep', 'pron', 'conj', 'particle', 'proper', 'phrase'] },
  { key: 'gender', type: 'select', level: 'entry', labels: { ar: 'الجنس', fr: 'Genre', en: 'Gender' }, options: ['m', 'f', 'mf'] },
  { key: 'number', type: 'select', level: 'entry', labels: { ar: 'العدد', fr: 'Nombre', en: 'Number' }, options: ['sg', 'du', 'pl', 'coll'] },
  { key: 'plural', type: 'text', level: 'entry', options: [], labels: { ar: 'الجمع', fr: 'Pluriel', en: 'Plural' } },
  { key: 'ipa', type: 'text', level: 'entry', options: [], labels: { ar: 'النطق (IPA)', fr: 'Prononciation (API)', en: 'Pronunciation (IPA)' } },
  { key: 'domain', type: 'multiselect', level: 'sense', labels: { ar: 'المجال', fr: 'Domaine', en: 'Domain' },
    options: ['general', 'fiqh', 'medicine', 'linguistics', 'law', 'science', 'economics', 'philosophy', 'religion', 'computing'] },
  { key: 'register', type: 'select', level: 'sense', labels: { ar: 'المستوى اللغوي', fr: 'Registre', en: 'Register' },
    options: ['classical', 'standard', 'colloquial', 'technical', 'archaic', 'literary'] },
];

export function defaultSettings(partial: Partial<ProjectSettings> = {}): ProjectSettings {
  return {
    title: '',
    author: '',
    languages: [
      { code: 'ar', role: 'source', position: 0 },
      { code: 'fr', role: 'target', position: 1 },
    ],
    sortMode: 'alphabetical',
    ignoreArticle: true,
    hamzaMode: 'carrier',
    taMarbuta: 'ta',
    backwardAccents: true,
    showRoot: true,
    ...partial,
  };
}
