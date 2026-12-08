/**
 * Page layout settings (paper, margins, columns, typography, running heads,
 * numbering, footnotes, thumb index) with a live sample page.
 */
import { ffScript } from '@shared/lang/fulfulde';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDoc, MediaInfo } from '@shared/types';
import type { PlanInput } from '@shared/layout/plan';
import { PAGE_PRESETS, type LayoutSettings, type PagePreset } from '@shared/layout/settings';
import { availableFamilies } from '@shared/fonts/registry';
import { CHAPTER_STYLES, TEXT_STYLE_KEYS, type TextStyle, type TextStyleKey } from '@shared/layout/settings';
import type { NumeralStyle } from '@shared/lang/numerals';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { PagedBook } from '../book/PagedBook';
import { Modal } from './Modal';

type Tab = 'page' | 'text' | 'styles' | 'heads' | 'notes';
const NUMERALS: NumeralStyle[] = ['western', 'arabic-indic', 'adlam', 'roman', 'roman-upper', 'abjad'];
const SAMPLE = 40;

/** Numeric input bound to a number, with min/max/step. */
function Num({ label, value, onChange, min, max, step = 1, unit }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}{unit ? ` (${unit})` : ''}</span>
      <input className="input" type="number" min={min} max={max} step={step} value={value}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); }} />
    </label>
  );
}

export function LayoutDialog() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const selectedId = useApp((s) => s.selectedId);
  const close = () => useApp.getState().setDialog(null);
  const [tab, setTab] = useState<Tab>('page');
  const [l, setL] = useState<LayoutSettings>(info.layout);
  const [sample, setSample] = useState<EntryDoc[]>([]);
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const set = <K extends keyof LayoutSettings>(k: K, v: LayoutSettings[K]) => setL((p) => ({ ...p, [k]: v }));
  const families = availableFamilies(info.fonts);
  // Fulfulde needs ɓ ɗ ŋ ɲ ƴ: warn when the Latin font cannot show them.
  const usesAfricanLatin = info.settings.languages.some((x) => ffScript(x.code) === 'Latn');
  // Ajami (Adamawa) letters ࢡ ࢨ ࢩ: a font without them breaks the joining of the word.
  const usesAjami = info.settings.languages.some((x) => ffScript(x.code) === 'Arab');
  const setStyle = (k: TextStyleKey, patch: Partial<TextStyle>) => setL((p) => {
    const next: TextStyle = { ...p.styles[k], ...patch };
    (Object.keys(next) as (keyof TextStyle)[]).forEach((x) => { if (next[x] === undefined || next[x] === '') delete next[x]; });
    const styles = { ...p.styles };
    if (Object.keys(next).length) styles[k] = next; else delete styles[k];
    return { ...p, styles };
  });
  const tri = (v: boolean | undefined) => (v === undefined ? '' : v ? '1' : '0');
  const fromTri = (s: string) => (s === '' ? undefined : s === '1');

  // Sample: entries around the selected one (or the first ones).
  useEffect(() => {
    const list = useApp.getState().entries;
    const i = Math.max(0, list.findIndex((e) => e.id === selectedId));
    const start = Math.max(0, i - 8);
    void api('entries:getMany', list.slice(start, start + SAMPLE).map((e) => e.id)).then(async (docs) => {
      const ids = [...new Set(docs.flatMap((d) => d.images.map((m) => m.mediaId)))];
      setMedia(ids.length ? await api('media:info', ids) : []);
      setSample(docs);
    });
  }, [selectedId]);

  const input = useMemo((): PlanInput | null => sample.length ? {
    settings: info.settings, fields: info.fields, frontMatter: info.frontMatter, entries: sample, media,
    layout: { ...l, bodyOnRecto: false }, includeFrontMatter: false, includeIndexes: false,
  } : null, [sample, media, info, l]);

  const save = async () => {
    const next = await api('project:saveLayout', l);
    await useApp.getState().setInfo(next);
    close();
  };

  const preset = (p: PagePreset) => setL((x) => ({ ...x, page: p === 'custom' ? { ...x.page, preset: p } : { preset: p, ...PAGE_PRESETS[p] } }));
  const margin = (k: keyof LayoutSettings['margins'], v: number) => setL((x) => ({ ...x, margins: { ...x.margins, [k]: v } }));
  const numSel = (value: NumeralStyle, onChange: (v: NumeralStyle) => void) => (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value as NumeralStyle)}>
      {NUMERALS.map((n) => <option key={n} value={n}>{t(`layout.numerals.${n}`)}</option>)}
    </select>
  );

  return (
    <Modal wide title={t('layout.title')} onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={() => setL(info.layout)}>{t('layout.revert')}</button>
        <button type="button" className="btn" onClick={() => useApp.getState().setDialog('templates')}>{t('templates.title')}…</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" onClick={() => void save()}>{t('settings.save')}</button>
      </>}>
      <div className="layout-dialog">
        <div className="layout-form">
          <div className="tabs" role="tablist">
            {(['page', 'text', 'styles', 'heads', 'notes'] as Tab[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {t(`layout.tabs.${k}`)}
              </button>
            ))}
          </div>

          {tab === 'page' && (
            <div className="form">
              <label className="field"><span className="field-label">{t('layout.paper')}</span>
                <select className="input" value={l.page.preset} onChange={(e) => preset(e.target.value as PagePreset)}>
                  {(Object.keys(PAGE_PRESETS) as PagePreset[]).map((p) => (
                    <option key={p} value={p}>{p} — {PAGE_PRESETS[p as keyof typeof PAGE_PRESETS].width} × {PAGE_PRESETS[p as keyof typeof PAGE_PRESETS].height} mm</option>
                  ))}
                  <option value="custom">{t('layout.custom')}</option>
                </select>
              </label>
              {l.page.preset === 'custom' && (
                <div className="grid2">
                  <Num label={t('layout.width')} unit="mm" min={80} max={420} value={l.page.width} onChange={(v) => set('page', { ...l.page, width: v })} />
                  <Num label={t('layout.height')} unit="mm" min={100} max={600} value={l.page.height} onChange={(v) => set('page', { ...l.page, height: v })} />
                </div>
              )}
              <fieldset>
                <legend>{t('layout.margins')} (mm)</legend>
                <div className="grid2">
                  <Num label={t('layout.top')} min={5} max={60} value={l.margins.top} onChange={(v) => margin('top', v)} />
                  <Num label={t('layout.bottom')} min={5} max={60} value={l.margins.bottom} onChange={(v) => margin('bottom', v)} />
                  <Num label={t('layout.inner')} min={5} max={60} value={l.margins.inner} onChange={(v) => margin('inner', v)} />
                  <Num label={t('layout.outer')} min={5} max={60} value={l.margins.outer} onChange={(v) => margin('outer', v)} />
                </div>
                <p className="hint">{t('layout.mirrorHint')}</p>
              </fieldset>
              <div className="grid2">
                <label className="field"><span className="field-label">{t('layout.columns')}</span>
                  <div className="seg">
                    {([1, 2, 3] as const).map((n) => (
                      <button key={n} type="button" className={l.columns === n ? 'on' : ''} onClick={() => set('columns', n)}>{n}</button>
                    ))}
                  </div>
                </label>
                <Num label={t('layout.gap')} unit="mm" min={2} max={20} step={0.5} value={l.columnGap} onChange={(v) => set('columnGap', v)} />
              </div>
              <label className="check"><input type="checkbox" checked={l.columnRule} onChange={(e) => set('columnRule', e.target.checked)} /> {t('layout.rule')}</label>
            </div>
          )}

          {tab === 'text' && (
            <div className="form">
              <div className="grid2">
                <label className="field"><span className="field-label">{t('layout.fontArabic')}</span>
                  <select className="input" value={l.fonts.arabic} onChange={(e) => set('fonts', { ...l.fonts, arabic: e.target.value })}>
                    {families.filter((f) => f.scripts.arabic).map((f) => <option key={f.family} value={f.family}>{f.family}{f.bundled ? '' : ' ★'}</option>)}
                  </select>
                  {usesAjami && families.find((f) => f.family === l.fonts.arabic)?.scripts.ajami === false
                    && <span className="hint warn" role="note">{t('layout.noAjamiLetters')}</span>}
                </label>
                <label className="field"><span className="field-label">{t('layout.fontLatin')}</span>
                  <select className="input" value={l.fonts.latin} onChange={(e) => set('fonts', { ...l.fonts, latin: e.target.value })}>
                    {families.filter((f) => f.scripts.latin).map((f) => <option key={f.family} value={f.family}>{f.family}{f.bundled ? '' : ' ★'}</option>)}
                  </select>
                  {usesAfricanLatin && families.find((f) => f.family === l.fonts.latin)?.scripts.african === false
                    && <span className="hint warn" role="note">{t('layout.noAfricanLetters')}</span>}
                </label>
                <Num label={t('layout.fontSize')} unit="pt" min={6} max={18} step={0.5} value={l.fontSize} onChange={(v) => set('fontSize', v)} />
                <Num label={t('layout.lineHeight')} min={1} max={2.2} step={0.05} value={l.lineHeight} onChange={(v) => set('lineHeight', v)} />
                <Num label={t('layout.headwordScale')} min={1} max={2} step={0.05} value={l.headwordScale} onChange={(v) => set('headwordScale', v)} />
                <Num label={t('layout.entrySpacing')} unit="pt" min={0} max={12} step={0.5} value={l.entrySpacing} onChange={(v) => set('entrySpacing', v)} />
                <Num label={t('layout.hangingIndent')} unit="mm" min={0} max={10} step={0.5} value={l.hangingIndent} onChange={(v) => set('hangingIndent', v)} />
              </div>
              <label className="check"><input type="checkbox" checked={l.justify} onChange={(e) => set('justify', e.target.checked)} /> {t('layout.justify')}</label>
              <p className="hint">{t('layout.fontsHint')}</p>
            </div>
          )}

          {tab === 'styles' && (
            <div className="form">
              <div className="grid2">
                <label className="field"><span className="field-label">{t('layout.accent')}</span>
                  <input type="color" className="input color" value={l.accent} onChange={(e) => set('accent', e.target.value)} /></label>
                <label className="field"><span className="field-label">{t('layout.chapterStyle')}</span>
                  <select className="input" value={l.chapterStyle} onChange={(e) => set('chapterStyle', e.target.value as LayoutSettings['chapterStyle'])}>
                    {CHAPTER_STYLES.map((c) => <option key={c} value={c}>{t(`layout.chapterStyles.${c}`)}</option>)}
                  </select></label>
              </div>
              <label className="check"><input type="checkbox" checked={l.headRule} onChange={(e) => set('headRule', e.target.checked)} /> {t('layout.headRule')}</label>
              <p className="hint">{t('layout.stylesHint')}</p>
              <table className="styles-table">
                <thead><tr><th>{t('layout.element')}</th><th>{t('layout.font')}</th><th>{t('layout.scale')}</th><th>B</th><th><i>I</i></th><th>{t('layout.color')}</th><th /></tr></thead>
                <tbody>
                  {TEXT_STYLE_KEYS.map((k) => {
                    const st = l.styles[k] ?? {};
                    return (
                      <tr key={k} className={Object.keys(st).length ? 'set' : ''}>
                        <td>{t(`layout.el.${k}`)}</td>
                        <td><select className="input" value={st.font ?? ''} onChange={(e) => setStyle(k, { font: e.target.value || undefined })}>
                          <option value="">—</option>
                          {families.map((f) => <option key={f.family} value={f.family}>{f.family}</option>)}
                        </select></td>
                        <td><input className="input" type="number" min={0.5} max={3} step={0.05} value={st.scale ?? ''} placeholder="1"
                          onChange={(e) => setStyle(k, { scale: e.target.value ? Number(e.target.value) : undefined })} /></td>
                        <td><select className="input" value={tri(st.bold)} onChange={(e) => setStyle(k, { bold: fromTri(e.target.value) })}>
                          <option value="">—</option><option value="1">✓</option><option value="0">✗</option></select></td>
                        <td><select className="input" value={tri(st.italic)} onChange={(e) => setStyle(k, { italic: fromTri(e.target.value) })}>
                          <option value="">—</option><option value="1">✓</option><option value="0">✗</option></select></td>
                        <td><input type="color" className="input color" value={st.color ?? '#111111'} onChange={(e) => setStyle(k, { color: e.target.value })} /></td>
                        <td>{Object.keys(st).length > 0 && <button type="button" className="icon-btn" title={t('layout.resetStyle')}
                          onClick={() => setL((p) => { const s = { ...p.styles }; delete s[k]; return { ...p, styles: s }; })}>↺</button>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'heads' && (
            <div className="form">
              <label className="check"><input type="checkbox" checked={l.runningHead} onChange={(e) => set('runningHead', e.target.checked)} /> {t('layout.runningHead')}</label>
              <label className="check"><input type="checkbox" checked={l.thumbIndex} onChange={(e) => set('thumbIndex', e.target.checked)} /> {t('layout.thumbIndex')}</label>
              <label className="field"><span className="field-label">{t('layout.chapterMode')}</span>
                <select className="input" value={l.chapterMode} onChange={(e) => set('chapterMode', e.target.value as LayoutSettings['chapterMode'])}>
                  <option value="newPage">{t('layout.chapterNewPage')}</option>
                  <option value="inline">{t('layout.chapterInline')}</option>
                </select>
              </label>
              <label className="check"><input type="checkbox" checked={l.bodyOnRecto} onChange={(e) => set('bodyOnRecto', e.target.checked)} /> {t('layout.bodyOnRecto')}</label>
              <fieldset>
                <legend>{t('layout.numbering')}</legend>
                <div className="grid2">
                  <label className="field"><span className="field-label">{t('layout.folio')}</span>
                    <select className="input" value={l.folio} onChange={(e) => set('folio', e.target.value as LayoutSettings['folio'])}>
                      <option value="bottom">{t('layout.folioBottom')}</option>
                      <option value="top">{t('layout.folioTop')}</option>
                    </select>
                  </label>
                  <Num label={t('layout.startAt')} min={1} max={9999} value={l.numbering.startAt} onChange={(v) => set('numbering', { ...l.numbering, startAt: v })} />
                  <label className="field"><span className="field-label">{t('layout.bodyNumerals')}</span>
                    {numSel(l.numbering.body, (v) => set('numbering', { ...l.numbering, body: v }))}</label>
                  <label className="field"><span className="field-label">{t('layout.frontNumerals')}</span>
                    {numSel(l.numbering.front, (v) => set('numbering', { ...l.numbering, front: v }))}</label>
                </div>
              </fieldset>
            </div>
          )}

          {tab === 'notes' && (
            <div className="form">
              <label className="field"><span className="field-label">{t('layout.footnotes')}</span>
                <select className="input" value={l.footnotes} onChange={(e) => set('footnotes', e.target.value as LayoutSettings['footnotes'])}>
                  <option value="page">{t('layout.footnotesPage')}</option>
                  <option value="global">{t('layout.footnotesGlobal')}</option>
                </select>
              </label>
              <fieldset>
                <legend>{t('layout.pdf')}</legend>
                <label className="check"><input type="checkbox" checked={l.pdf.cropMarks} onChange={(e) => set('pdf', { ...l.pdf, cropMarks: e.target.checked })} /> {t('layout.cropMarks')}</label>
                <Num label={t('layout.bleed')} unit="mm" min={0} max={10} step={0.5} value={l.pdf.bleed} onChange={(v) => set('pdf', { ...l.pdf, bleed: v })} />
              </fieldset>
            </div>
          )}
        </div>
        <div className="layout-sample">
          <PagedBook input={input} scale="fit" debounce={250} activeId={selectedId} emptyText={t('layout.noSample')} />
        </div>
      </div>
    </Modal>
  );
}
