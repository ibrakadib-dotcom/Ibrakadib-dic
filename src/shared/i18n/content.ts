/**
 * Strings that appear in the printed dictionary (not the UI): labels of
 * grammatical codes, relation types, front-matter headings. The printed
 * metalanguage is the headword language when it is ar/fr/en, otherwise English.
 * The UI reuses `options` and `relationTypes` from here.
 */

export type MetaLang = 'ar' | 'fr' | 'en';

const ar = {
  options: {
    pos: { noun: 'اسم', verb: 'فعل', adj: 'صفة', adv: 'ظرف', prep: 'حرف جر', pron: 'ضمير', conj: 'حرف عطف', particle: 'حرف', proper: 'اسم علم', phrase: 'عبارة' },
    gender: { m: 'مذكر', f: 'مؤنث', mf: 'يذكر ويؤنث' },
    number: { sg: 'مفرد', du: 'مثنى', pl: 'جمع', coll: 'اسم جنس جمعي' },
    domain: { general: 'عام', fiqh: 'فقه', medicine: 'طب', linguistics: 'لسانيات', law: 'قانون', science: 'علوم', economics: 'اقتصاد', philosophy: 'فلسفة', religion: 'دين', computing: 'حوسبة' },
    register: { classical: 'تراثي', standard: 'فصيح معاصر', colloquial: 'عامي', technical: 'اصطلاحي', archaic: 'مهجور', literary: 'أدبي' },
  } as Record<string, Record<string, string>>,
  relationTypes: { synonym: 'مرادف', antonym: 'ضد', see: 'انظر', compare: 'قارن' } as Record<string, string>,
  print: {
    toc: 'المحتويات', introduction: 'المقدمة', guide: 'دليل الاستعمال', symbols: 'الرموز والمختصرات',
    reverseIndex: 'فهرس {{lang}}', dictionary: 'المعجم', chapter: 'باب {{c}}',
    edition: 'الطبعة', isbn: 'ردمك (ISBN)', publisher: 'الناشر', year: 'سنة النشر', place: 'مكان النشر',
    rights: 'جميع الحقوق محفوظة', by: 'تأليف',
    sym: {
      example: 'مثال', reference: 'إحالة إلى مدخل آخر', root: 'الجذر', plural: 'الجمع', ipa: 'النطق',
      sense: 'رقم المعنى', homonym: 'رقم المشترك اللفظي', note: 'حاشية', pluralAbbr: 'ج',
    },
    labels: 'التسميات المستعملة',
  },
  languages: { ar: 'العربية', fr: 'الفرنسية', en: 'الإنجليزية', es: 'الإسبانية', de: 'الألمانية', it: 'الإيطالية', tr: 'التركية', fa: 'الفارسية', ur: 'الأردية', ru: 'الروسية', zh: 'الصينية' } as Record<string, string>,
};

export type ContentStrings = typeof ar;

const fr: ContentStrings = {
  options: {
    pos: { noun: 'nom', verb: 'verbe', adj: 'adjectif', adv: 'adverbe', prep: 'préposition', pron: 'pronom', conj: 'conjonction', particle: 'particule', proper: 'nom propre', phrase: 'locution' },
    gender: { m: 'masculin', f: 'féminin', mf: 'masc. et fém.' },
    number: { sg: 'singulier', du: 'duel', pl: 'pluriel', coll: 'collectif' },
    domain: { general: 'général', fiqh: 'droit musulman', medicine: 'médecine', linguistics: 'linguistique', law: 'droit', science: 'sciences', economics: 'économie', philosophy: 'philosophie', religion: 'religion', computing: 'informatique' },
    register: { classical: 'classique', standard: 'standard', colloquial: 'familier', technical: 'technique', archaic: 'vieilli', literary: 'littéraire' },
  },
  relationTypes: { synonym: 'Synonyme', antonym: 'Antonyme', see: 'Voir', compare: 'Comparer' },
  print: {
    toc: 'Table des matières', introduction: 'Introduction', guide: "Guide d'utilisation", symbols: 'Symboles et abréviations',
    reverseIndex: 'Index {{lang}}', dictionary: 'Dictionnaire', chapter: 'Lettre {{c}}',
    edition: 'Édition', isbn: 'ISBN', publisher: 'Éditeur', year: 'Année', place: 'Lieu',
    rights: 'Tous droits réservés', by: 'par',
    sym: {
      example: 'exemple', reference: 'renvoi à une autre entrée', root: 'racine', plural: 'pluriel', ipa: 'prononciation',
      sense: 'numéro de sens', homonym: "numéro d'homonyme", note: 'note', pluralAbbr: 'pl.',
    },
    labels: 'Étiquettes utilisées',
  },
  languages: { ar: 'arabe', fr: 'français', en: 'anglais', es: 'espagnol', de: 'allemand', it: 'italien', tr: 'turc', fa: 'persan', ur: 'ourdou', ru: 'russe', zh: 'chinois' },
};

const en: ContentStrings = {
  options: {
    pos: { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb', prep: 'preposition', pron: 'pronoun', conj: 'conjunction', particle: 'particle', proper: 'proper noun', phrase: 'phrase' },
    gender: { m: 'masculine', f: 'feminine', mf: 'masc. & fem.' },
    number: { sg: 'singular', du: 'dual', pl: 'plural', coll: 'collective' },
    domain: { general: 'general', fiqh: 'Islamic jurisprudence', medicine: 'medicine', linguistics: 'linguistics', law: 'law', science: 'science', economics: 'economics', philosophy: 'philosophy', religion: 'religion', computing: 'computing' },
    register: { classical: 'classical', standard: 'standard', colloquial: 'colloquial', technical: 'technical', archaic: 'archaic', literary: 'literary' },
  },
  relationTypes: { synonym: 'Synonym', antonym: 'Antonym', see: 'See', compare: 'Compare' },
  print: {
    toc: 'Contents', introduction: 'Introduction', guide: 'How to use this dictionary', symbols: 'Symbols and abbreviations',
    reverseIndex: '{{lang}} index', dictionary: 'Dictionary', chapter: 'Letter {{c}}',
    edition: 'Edition', isbn: 'ISBN', publisher: 'Publisher', year: 'Year', place: 'Place',
    rights: 'All rights reserved', by: 'by',
    sym: {
      example: 'example', reference: 'cross-reference to another entry', root: 'root', plural: 'plural', ipa: 'pronunciation',
      sense: 'sense number', homonym: 'homonym number', note: 'note', pluralAbbr: 'pl.',
    },
    labels: 'Labels used',
  },
  languages: { ar: 'Arabic', fr: 'French', en: 'English', es: 'Spanish', de: 'German', it: 'Italian', tr: 'Turkish', fa: 'Persian', ur: 'Urdu', ru: 'Russian', zh: 'Chinese' },
};

export const CONTENT_STRINGS: Record<MetaLang, ContentStrings> = { ar, fr, en };

export function metaLangFor(sourceLang: string): MetaLang {
  return (['ar', 'fr', 'en'] as const).includes(sourceLang as MetaLang) ? (sourceLang as MetaLang) : 'en';
}

export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}
