import { CONTENT_STRINGS } from '@shared/i18n/content';

/** Arabic UI strings (reference language: every key must exist here). */
const ar = {
  app: { name: 'صانع المعاجم', tagline: 'تأليف المعاجم الثنائية والثلاثية اللغة وتنسيقها وإخراجها' },
  menu: {
    file: 'ملف', edit: 'تحرير', entry: 'مدخل', view: 'عرض', tools: 'أدوات', help: 'مساعدة',
    newProject: 'مشروع جديد…', openProject: 'فتح مشروع…', closeProject: 'إغلاق المشروع', projectSettings: 'إعدادات المشروع…',
    newEntry: 'مدخل جديد', deleteEntry: 'حذف المدخل', undo: 'تراجع', redo: 'إعادة', find: 'بحث',
    quality: 'تقرير فحص الجودة', stats: 'لوحة الإحصاءات', shortcuts: 'اختصارات لوحة المفاتيح…',
    keyboard: 'اللوحة العربية الافتراضية', theme: 'الوضع الداكن', language: 'لغة الواجهة', preview: 'المعاينة الحية',
    about: 'حول صانع المعاجم', nextEntry: 'المدخل التالي', prevEntry: 'المدخل السابق', addSense: 'إضافة معنى',
  },
  toolbar: {
    search: 'ابحث… (يتجاهل التشكيل والهمزات)', scope: { all: 'الكل', headword: 'المداخل', translation: 'الترجمات', root: 'الجذر' },
    allStatuses: 'كل الحالات', sort: { alphabetical: 'ترتيب ألفبائي', root: 'ترتيب جذري' },
  },
  status: { draft: 'مسودة', review: 'قيد المراجعة', approved: 'معتمد' },
  list: { empty: 'لا توجد مداخل بعد. أضف أول مدخل.', noMatch: 'لا نتائج مطابقة.', ai: 'فيه اقتراح من الذكاء الاصطناعي لم يُراجَع' },
  editor: {
    noSelection: 'اختر مدخلًا من القائمة أو أنشئ مدخلًا جديدًا.',
    headword: 'الكلمة المدخل', homonym: 'رقم المشترك', root: 'الجذر', rootInvalid: 'جذر غير صالح',
    sortAs: 'يُرتَّب كـ', sortAsHint: 'اتركه فارغًا ليُرتَّب المدخل حسب لفظه',
    details: 'معلومات المدخل', senses: 'المعاني', sense: 'المعنى {{n}}', definition: 'تعريف مختصر',
    translations: 'الترجمات', addTranslation: 'ترجمة أخرى', examples: 'الأمثلة', addExample: 'إضافة مثال',
    relations: 'المترادفات والأضداد والإحالات', addRelation: 'إضافة علاقة', relationTarget: 'اكتب الكلمة…',
    relationBroken: 'إحالة مكسورة: المدخل غير موجود', goTo: 'انتقل إلى المدخل',
    footnotes: 'الحواشي', addFootnote: 'إضافة حاشية', footnote: 'حاشية {{n}}',
    addSense: 'إضافة معنى', moveUp: 'إلى الأعلى', moveDown: 'إلى الأسفل', remove: 'حذف',
    confirmDelete: 'حذف المدخل «{{w}}»؟ يمكنك التراجع عن ذلك.', newEntry: 'مدخل جديد', unsavedNew: 'اكتب الكلمة المدخل ليُحفظ المدخل.',
    statusLabel: 'الحالة', created: 'أُنشئ', updated: 'عُدِّل',
  },
  relationTypes: CONTENT_STRINGS.ar.relationTypes,
  preview: { title: 'معاينة الصفحة', note: 'معاينة مبدئية — الإخراج الكامل للصفحات في المرحلة الثانية', page: 'ص' },
  welcome: {
    title: 'صانع المعاجم', subtitle: 'ابدأ معجمًا جديدًا أو افتح مشروعًا موجودًا',
    new: 'مشروع جديد', open: 'فتح مشروع…', recent: 'المشاريع الأخيرة', none: 'لا مشاريع حديثة',
  },
  project: {
    newTitle: 'مشروع معجم جديد', title: 'عنوان المعجم', author: 'المؤلف', source: 'لغة المداخل',
    target1: 'لغة الترجمة الأولى', target2: 'لغة الترجمة الثانية (اختيارية)', none: '— بلا —', create: 'إنشاء…', cancel: 'إلغاء',
    errorSame: 'يجب أن تختلف اللغات.',
  },
  settings: {
    title: 'إعدادات المشروع', tabs: { general: 'عام', languages: 'اللغات', sorting: 'الترتيب', fields: 'الحقول' },
    save: 'حفظ', close: 'إغلاق',
    sortMode: 'نوع الترتيب', ignoreArticle: 'تجاهل «ال» التعريف في الترتيب',
    hamzaMode: 'ترتيب الهمزة', hamza: { carrier: 'حسب كرسيّها (ؤ مع الواو، ئ مع الياء)', alif: 'كل همزة مع الألف' },
    taMarbuta: 'التاء المربوطة', ta: { ta: 'تُرتَّب مع التاء', ha: 'تُرتَّب مع الهاء' },
    backwardAccents: 'مقارنة النبرات من آخر الكلمة (عرف المعاجم الفرنسية: cote, côte, coté, côté)',
    showRoot: 'إظهار حقل الجذر',
    fieldsHelp: 'فعّل الحقول التي يحتاجها هذا المعجم، أو أضف حقولًا خاصة بك.',
    visible: 'ظاهر', level: { entry: 'للمدخل', sense: 'لكل معنى' },
    type: { text: 'نص', select: 'قائمة', multiselect: 'قائمة متعددة', number: 'رقم', bool: 'نعم/لا' },
    addField: 'إضافة حقل مخصص', fieldLabel: 'اسم الحقل', options: 'الخيارات (مفصولة بفواصل)', builtin: 'أساسي',
    resortNote: 'تغيير الترتيب يعيد ترتيب المعجم كله.',
  },
  languages: { ar: 'العربية', fr: 'الفرنسية', en: 'الإنجليزية', es: 'الإسبانية', de: 'الألمانية', it: 'الإيطالية', tr: 'التركية', fa: 'الفارسية', ur: 'الأردية', ru: 'الروسية', zh: 'الصينية' },
  options: CONTENT_STRINGS.ar.options,
  quality: {
    title: 'تقرير فحص الجودة', none: 'لم يُعثر على مشكلات. 👍', count: '{{n}} تنبيه',
    kinds: { duplicate: 'مدخل مكرر', 'broken-reference': 'إحالة مكسورة', 'missing-translation': 'ترجمة ناقصة', 'empty-sense': 'مدخل بلا معانٍ', 'missing-root': 'جذر ناقص' },
    refresh: 'تحديث',
  },
  stats: { title: 'لوحة الإحصاءات', total: 'مجموع المداخل', progress: 'نسبة الإنجاز (المعتمد)', byChapter: 'المداخل حسب الحرف', byStatus: 'حسب الحالة' },
  shortcuts: {
    title: 'اختصارات لوحة المفاتيح', press: 'اضغط الاختصار الجديد…', reset: 'استعادة الافتراضي', change: 'تغيير', conflict: 'مستخدم في: {{a}}',
  },
  statusbar: { saved: 'محفوظ تلقائيًا {{t}}', saving: 'جارٍ الحفظ…', entries: '{{n}} مدخلًا', shown: 'المعروض {{n}} من {{t}}', error: 'خطأ في الحفظ: {{e}}' },
  keyboard: { title: 'لوحة المفاتيح العربية', close: 'إغلاق', marks: 'التشكيل', hamza: 'الهمزات', punct: 'علامات', letters: 'الحروف' },
  common: { ok: 'موافق', cancel: 'إلغاء', yes: 'نعم', no: 'لا', close: 'إغلاق', delete: 'حذف' },
};
export default ar;
export type Strings = typeof ar;
