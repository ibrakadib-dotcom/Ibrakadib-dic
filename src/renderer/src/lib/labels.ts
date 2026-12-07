/** Helpers turning stored codes into localized labels. */
import type { TFunction } from 'i18next';
import type { FieldDef } from '@shared/types';
import type { RenderContext } from '@shared/layout/entryHtml';
import type { NumeralStyle } from '@shared/lang/numerals';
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

/**
 * Context for rendering entries as they will be printed: labels come from
 * the dictionary's headword language when it is one of the UI languages
 * (the printed metalanguage), otherwise from the current UI language.
 */
export function renderContext(opts: {
  sourceLang: string; targetLangs: string[]; fields: FieldDef[]; showRoot: boolean; activeId?: string;
}): RenderContext {
  const meta = ['ar', 'fr', 'en'].includes(opts.sourceLang) ? opts.sourceLang : i18n.language;
  const t = i18n.getFixedT(meta);
  const numerals: NumeralStyle = opts.sourceLang === 'ar' ? 'arabic-indic' : 'western';
  return {
    ...opts,
    optionLabel: (key, code) => optionLabel(t, key, code),
    relationLabel: (type) => t(`relationTypes.${type}`),
    fieldLabel: (f) => fieldLabel(f, meta),
    numerals,
  };
}
