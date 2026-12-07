import { describe, expect, it } from 'vitest';
import { renderEntryHtml, type RenderContext } from '@shared/layout/entryHtml';
import { emptyEntry, newId } from '@shared/types';

const ctx: RenderContext = {
  sourceLang: 'ar',
  targetLangs: ['fr', 'en'],
  fields: [
    { id: '1', key: 'pos', labels: { ar: 'نوع', fr: '', en: '' }, type: 'select', options: ['noun'], level: 'entry', builtin: true, visible: true, position: 0 },
    { id: '2', key: 'plural', labels: { ar: 'الجمع', fr: '', en: '' }, type: 'text', options: [], level: 'entry', builtin: true, visible: true, position: 1 },
    { id: '3', key: 'domain', labels: { ar: 'المجال', fr: '', en: '' }, type: 'multiselect', options: ['medicine'], level: 'sense', builtin: true, visible: true, position: 2 },
  ],
  optionLabel: (_k, c) => ({ noun: 'اسم', medicine: 'طب' })[c] ?? c,
  relationLabel: (t) => ({ synonym: 'مرادف' })[t] ?? t,
  fieldLabel: (f) => f.labels.ar,
  numerals: 'arabic-indic',
  showRoot: true,
};

describe('renderEntryHtml', () => {
  const e = emptyEntry(['fr', 'en'], 'كِتَاب');
  e.root = 'كتب';
  e.homonymNo = 1;
  e.fields = { pos: 'noun', plural: 'كُتُب' };
  e.senses[0].translations = [
    { id: newId(), lang: 'fr', text: 'livre' }, { id: newId(), lang: 'fr', text: 'ouvrage' }, { id: newId(), lang: 'en', text: 'book' },
  ];
  e.senses[0].fields = { domain: '["medicine"]' };
  e.senses[0].examples = [{ id: newId(), texts: { ar: 'قرأتُ كتابًا', fr: "J'ai lu un livre" } }];
  e.senses.push({ id: newId(), definition: '', translations: [{ id: newId(), lang: 'fr', text: 'lettre' }], examples: [], fields: {} });
  e.relations = [{ id: newId(), type: 'synonym', toEntryId: null, toText: 'سِفْر' }];
  const html = renderEntryHtml(e, ctx);

  it('renders headword, homonym, grammar and root', () => {
    expect(html).toContain('<span class="lx-hw" lang="ar" dir="rtl">كِتَاب<sup class="lx-hom">١</sup></span>');
    expect(html).toContain('اسم؛ ج كُتُب');
    expect(html).toContain('[ك ت ب]');
  });
  it('numbers senses with the chosen numerals', () => {
    expect(html).toContain('<span class="lx-sn">١.</span>');
    expect(html).toContain('<span class="lx-sn">٢.</span>');
  });
  it('isolates each language with lang and dir attributes', () => {
    expect(html).toContain('<span class="lx-tr" lang="fr" dir="ltr">livre, ouvrage</span>');
    expect(html).toContain('<span class="lx-tr" lang="en" dir="ltr">book</span>');
    expect(html).toContain('ouvrage</span><span class="lx-langsep">\u00A0| </span><span class="lx-tr" lang="en"');
  });
  it('renders sense labels, examples and relations', () => {
    expect(html).toContain('(طب)');
    expect(html).toContain('J&#39;ai lu un livre');
    expect(html).toContain('مرادف:</span>');
  });
  it('escapes user content', () => {
    const bad = { ...e, headword: '<script>x</script>' };
    expect(renderEntryHtml(bad, ctx)).not.toContain('<script>');
  });
  it('omits the sense number when there is a single sense', () => {
    const one = { ...e, senses: [e.senses[0]] };
    expect(renderEntryHtml(one, ctx)).not.toContain('lx-sn');
  });
});
