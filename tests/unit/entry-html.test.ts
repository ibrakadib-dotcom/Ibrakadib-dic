import { describe, expect, it } from 'vitest';
import { entryRuns, makeRenderContext, renderEntryHtml, renderFigureHtml } from '@shared/layout/entryHtml';
import { emptyEntry, newId, type FieldDef } from '@shared/types';

const fields: FieldDef[] = [
  { id: '1', key: 'pos', labels: { ar: 'نوع', fr: '', en: '' }, type: 'select', options: ['noun'], level: 'entry', builtin: true, visible: true, position: 0 },
  { id: '2', key: 'plural', labels: { ar: 'الجمع', fr: '', en: '' }, type: 'text', options: [], level: 'entry', builtin: true, visible: true, position: 1 },
  { id: '3', key: 'domain', labels: { ar: 'المجال', fr: '', en: '' }, type: 'multiselect', options: ['medicine'], level: 'sense', builtin: true, visible: true, position: 2 },
  { id: '4', key: 'ipa', labels: { ar: 'النطق', fr: '', en: '' }, type: 'text', options: [], level: 'entry', builtin: true, visible: false, position: 3 },
];
const ctx = makeRenderContext({ sourceLang: 'ar', targetLangs: ['fr', 'en'], fields, showRoot: true });

function sample() {
  const e = emptyEntry(['fr', 'en'], 'كِتَاب');
  e.root = 'كتب';
  e.homonymNo = 1;
  e.fields = { pos: 'noun', plural: 'كُتُب', ipa: 'kitaːb' };
  e.senses[0].translations = [
    { id: newId(), lang: 'fr', text: 'livre' }, { id: newId(), lang: 'fr', text: 'ouvrage' }, { id: newId(), lang: 'en', text: 'book' },
  ];
  e.senses[0].fields = { domain: '["medicine"]' };
  e.senses[0].examples = [{ id: newId(), texts: { ar: 'قرأتُ كتابًا', fr: "J'ai lu un livre" } }];
  e.senses.push({ id: newId(), definition: '', translations: [{ id: newId(), lang: 'fr', text: 'lettre' }], examples: [], fields: {} });
  e.relations = [{ id: newId(), type: 'synonym', toEntryId: null, toText: 'سِفْر' }];
  e.footnotes = [{ id: 'fn1', text: 'حاشية' }];
  return e;
}

describe('entryRuns', () => {
  const runs = entryRuns(sample(), ctx);
  const of = (cls: string) => runs.filter((r) => r.cls === cls).map((r) => r.t);

  it('starts with the headword and homonym number', () => {
    expect(runs[0]).toEqual({ t: 'كِتَاب', cls: 'hw', lang: 'ar' });
    expect(runs[1]).toEqual({ t: '١', cls: 'hom', lang: 'ar' });
  });
  it('prints grammar labels in the metalanguage, plural with its abbreviation', () => {
    expect(of('gram')).toEqual(['اسم؛ ج كُتُب']);
    expect(of('root')).toEqual(['[ك ت ب]']);
  });
  it('omits hidden fields', () => expect(of('ipa')).toEqual([]));
  it('numbers senses only when there are several', () => {
    expect(of('sn')).toEqual(['١.', '٢.']);
    expect(entryRuns({ ...sample(), senses: [sample().senses[0]] }, ctx).some((r) => r.cls === 'sn')).toBe(false);
  });
  it('groups translations per language with a separator between languages', () => {
    expect(of('tr')).toEqual(['livre, ouvrage', 'book', 'lettre']);
    expect(of('langsep')).toHaveLength(1);
  });
  it('renders labels, examples, relations and footnote markers', () => {
    expect(of('label')).toEqual(['(طب)']);
    expect(of('exs')).toEqual(['قرأتُ كتابًا']);
    expect(of('ext')).toEqual(["J'ai lu un livre"]);
    expect(of('reltype')).toEqual(['مرادف:']);
    expect(runs.at(-1)).toEqual({ t: '١', cls: 'fnref', fn: 'fn1' });
  });
  it('uses French labels for a French-headword dictionary', () => {
    const fr = makeRenderContext({ sourceLang: 'fr', targetLangs: ['ar'], fields, showRoot: false });
    const e = { ...sample(), headword: 'livre', root: '' };
    expect(entryRuns(e, fr).find((r) => r.cls === 'gram')?.t).toBe('nom; pl. كُتُب');
  });
});

describe('renderEntryHtml', () => {
  const html = renderEntryHtml(sample(), ctx);
  it('isolates each language with lang and dir attributes', () => {
    expect(html).toContain('<span class="lx-hw" lang="ar" dir="rtl">كِتَاب</span><sup class="lx-hom" lang="ar" dir="rtl">١</sup>');
    expect(html).toContain('<span class="lx-tr" lang="fr" dir="ltr">livre, ouvrage</span><span class="lx-langsep"> | </span><span class="lx-tr" lang="en" dir="ltr">book</span>');
  });
  it('marks footnote references with their id', () => {
    expect(html).toContain('<sup class="lx-fnref" data-fn="fn1">١</sup>');
  });
  it('escapes user content', () => {
    expect(renderEntryHtml({ ...sample(), headword: '<script>x</script>' }, ctx)).not.toContain('<script>');
  });
  it('renders figures with a fixed aspect ratio', () => {
    const f = renderFigureHtml({ mediaId: 'm1', sizePct: 60, align: 'center', caption: 'شكل' }, 1.5, ctx, 'e1');
    expect(f).toContain('width:60%');
    expect(f).toContain('src="lexmedia://media/m1"');
    expect(f).toContain('aspect-ratio:1.5000');
    expect(f).toContain('<figcaption lang="ar" dir="rtl">شكل</figcaption>');
  });
});
