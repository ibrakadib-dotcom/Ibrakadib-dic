/** UI internationalization: Arabic, French and English, switched instantly. */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './ar';
import en from './en';
import fr from './fr';

export type UiLang = 'ar' | 'fr' | 'en';
export const UI_LANGS: UiLang[] = ['ar', 'fr', 'en'];
/** Languages offered for dictionary content (not the UI). */
export const CONTENT_LANGS = ['ar', 'fr', 'en', 'ff', 'ff-Adlm', 'ff-Arab', 'es', 'de', 'it', 'tr', 'fa', 'ur', 'ru', 'zh'] as const;

export function initialUiLang(): UiLang {
  const saved = localStorage.getItem('ui.lang') as UiLang | null;
  if (saved && UI_LANGS.includes(saved)) return saved;
  const nav = navigator.language.slice(0, 2) as UiLang;
  return UI_LANGS.includes(nav) ? nav : 'ar';
}

void i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, fr: { translation: fr }, en: { translation: en } },
  lng: initialUiLang(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

/** Switch the UI language and flip the page direction. */
export function applyUiLang(lang: UiLang): void {
  void i18n.changeLanguage(lang);
  localStorage.setItem('ui.lang', lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

export default i18n;
