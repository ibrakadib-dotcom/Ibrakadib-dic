/** Helpers turning stored codes into localized UI labels. */
import type { TFunction } from 'i18next';
import type { FieldDef } from '@shared/types';
import i18n from '../i18n';

/** Label of a select option: built-in codes are translated, custom options shown verbatim. */
export function optionLabel(t: TFunction, fieldKey: string, code: string): string {
  const k = `options.${fieldKey}.${code}`;
  return i18n.exists(k) ? t(k) : code;
}

export function fieldLabel(f: FieldDef, uiLang: string): string {
  return f.labels[uiLang as 'ar' | 'fr' | 'en'] || f.labels.en || f.labels.ar || f.key;
}

export function langName(t: TFunction, code: string): string {
  const k = `languages.${code}`;
  return i18n.exists(k) ? t(k) : code;
}
