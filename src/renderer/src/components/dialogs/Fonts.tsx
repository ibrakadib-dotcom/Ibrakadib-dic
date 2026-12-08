/**
 * Fonts of the book: bundled families and fonts imported into the project
 * file (TTF/OTF/WOFF), with a test panel (custom sample text with diacritics,
 * sizes, weights) and a check of characters a font cannot display.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { availableFamilies, type FontFamily } from '@shared/fonts/registry';
import { api } from '../../lib/api';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

const SAMPLES = {
  ar: 'بِسْمِ اللَّهِ — كِتَابٌ، كُتُبٌ؛ مَكْتَبَةٌ «مُسْتَشْفًى» إِنْشَاءٌ مَسْؤُولٌ قِرَاءَةٌ ١٢٣٤٥٦٧٨٩٠',
  latin: 'Œuvre, ça, naïve, cœur, été — Façade; “quotes” 1234567890',
};

export function FontsDialog() {
  const { t } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = () => useApp.getState().setDialog(null);
  const families = useMemo(() => availableFamilies(info.fonts), [info.fonts]);
  const [sel, setSel] = useState<string>(info.layout.fonts.arabic);
  const [sample, setSample] = useState(`${SAMPLES.ar}\n${SAMPLES.latin}`);
  const [size, setSize] = useState(28);
  // Side-by-side comparison with a second family, under shared spacing controls.
  const [cmp, setCmp] = useState('');
  const [lineHeight, setLineHeight] = useState(1.6);
  const [tracking, setTracking] = useState(0);
  const [missing, setMissing] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<{ file: string; code: string; message: string }[]>([]);
  const fam: FontFamily | undefined = families.find((f) => f.family === sel) ?? families[0];

  // Characters of the sample the selected imported family lacks (checked on its regular face).
  useEffect(() => {
    if (!fam || fam.bundled || !fam.faces.length) { setMissing(null); return; }
    const face = fam.faces.find((f) => f.weight === 400 && f.style === 'normal') ?? fam.faces[0];
    const h = setTimeout(() => void api('fonts:missing', face.id, sample).then(setMissing), 200);
    return () => clearTimeout(h);
  }, [fam, sample]);

  const importFonts = async () => {
    const r = await api('fonts:import');
    setErrors(r.errors);
    await useApp.getState().setInfo(r.info);
    if (r.added[0]) setSel(r.added[0].family);
  };

  const useAs = async (script: 'arabic' | 'latin') => {
    const next = await api('project:saveLayout', { ...info.layout, fonts: { ...info.layout.fonts, [script]: fam!.family } });
    await useApp.getState().setInfo(next);
  };

  const removeFace = async (id: string) => {
    const used = [info.layout.fonts.arabic, info.layout.fonts.latin, ...Object.values(info.layout.styles).map((s) => s?.font)];
    const face = info.fonts.find((f) => f.id === id);
    if (face && used.includes(face.family) && !window.confirm(t('fonts.confirmUsed', { f: face.family }))) return;
    await useApp.getState().setInfo(await api('fonts:delete', id));
  };

  return (
    <Modal wide title={t('fonts.title')} onClose={close}
      footer={<>
        <button type="button" className="btn" onClick={() => void importFonts()}>{t('fonts.import')}</button>
        <span className="spacer" />
        <button type="button" className="btn primary" onClick={close}>{t('common.close')}</button>
      </>}>
      <div className="fonts-dialog">
        <ul className="font-list" role="listbox" aria-label={t('fonts.title')}>
          {families.map((f) => (
            <li key={f.family}>
              <button type="button" role="option" aria-selected={f.family === fam?.family} className={f.family === fam?.family ? 'on' : ''} onClick={() => setSel(f.family)}>
                <span className="font-name" style={{ fontFamily: `'${f.family}'` }}>{f.family}</span>
                <span className="font-tags">
                  {f.bundled ? <em>{t('fonts.bundled')}</em> : <em className="imp">{t('fonts.imported', { n: f.faces.length })}</em>}
                  {f.scripts.arabic && <b>ع</b>}{f.scripts.latin && <b>Aa</b>}{f.scripts.african && <b title="ɓ ɗ ŋ ɲ ƴ">ɓŋ</b>}{f.scripts.ajami && <b title="ࢡ ࢨ ࢩ">ࢡ</b>}
                  {(info.layout.fonts.arabic === f.family || info.layout.fonts.latin === f.family) && <b className="use">✓</b>}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {fam && (
          <div className="font-test">
            <div className="font-test-head">
              <h3 style={{ fontFamily: `'${fam.family}'` }}>{fam.family}</h3>
              <button type="button" className="btn small" disabled={!fam.scripts.arabic} onClick={() => void useAs('arabic')}>{t('fonts.useArabic')}</button>
              <button type="button" className="btn small" disabled={!fam.scripts.latin} onClick={() => void useAs('latin')}>{t('fonts.useLatin')}</button>
            </div>
            <textarea className="input" dir="auto" rows={2} value={sample} onChange={(e) => setSample(e.target.value)} aria-label={t('fonts.sample')} />
            <label className="inline">{t('fonts.size')}
              <input type="range" min={10} max={72} value={size} onChange={(e) => setSize(Number(e.target.value))} /> <span className="muted">{size} px</span></label>
            <div className="font-controls">
              <label className="inline">{t('fonts.lineHeight')}
                <input type="range" min={1} max={2.6} step={0.05} value={lineHeight} onChange={(e) => setLineHeight(Number(e.target.value))} /> <span className="muted">{lineHeight.toFixed(2)}</span></label>
              <label className="inline">{t('fonts.tracking')}
                <input type="range" min={-0.05} max={0.3} step={0.01} value={tracking} onChange={(e) => setTracking(Number(e.target.value))} /> <span className="muted">{tracking.toFixed(2)} em</span></label>
              <label className="inline">{t('fonts.compareWith')}
                <select className="input" value={cmp} onChange={(e) => setCmp(e.target.value)} aria-label={t('fonts.compareWith')}>
                  <option value="">{t('fonts.noCompare')}</option>
                  {families.filter((f) => f.family !== fam.family).map((f) => <option key={f.family} value={f.family}>{f.family}</option>)}
                </select></label>
            </div>
            <div className={cmp ? 'specimens compare' : 'specimens'}>
              {(cmp ? [fam.family, cmp] : [fam.family]).map((family) => (
                <div key={family} className="specimen-col">
                  {cmp && <h4 className="specimen-family" style={{ fontFamily: `'${family}'` }}>{family}</h4>}
                  {[{ w: 400, i: false, k: 'regular' }, { w: 700, i: false, k: 'bold' }, { w: 400, i: true, k: 'italic' }].map((v) => (
                    <div key={v.k} className="specimen">
                      <span className="muted small">{t(`fonts.${v.k}`)}</span>
                      <p dir="auto" style={{ fontFamily: `'${family}', 'Last Resort'`, fontSize: size, fontWeight: v.w, fontStyle: v.i ? 'italic' : 'normal',
                        lineHeight, letterSpacing: tracking ? `${tracking}em` : undefined, whiteSpace: 'pre-wrap' }}>{sample}</p>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {tracking !== 0 && fam.scripts.arabic && <p className="hint">{t('fonts.trackingArabic')}</p>}
            {missing !== null && (
              missing.length
                ? <p className="warn-box">{t('fonts.missing', { n: missing.length })} <span className="missing-chars" dir="ltr">{missing.map((ch) => <code key={ch} title={`U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`}>{ch}</code>)}</span></p>
                : <p className="ok">{t('fonts.allPresent')}</p>
            )}
            {fam.bundled && <p className="hint">{t('fonts.bundledHint')}</p>}
            {!fam.bundled && (
              <table className="faces">
                <tbody>
                  {fam.faces.map((f) => (
                    <tr key={f.id}>
                      <td style={{ fontFamily: `'${f.family}'`, fontWeight: f.weight, fontStyle: f.style }}>{f.subfamily || `${f.weight} ${f.style}`}</td>
                      <td className="muted">{f.format.toUpperCase()} · {(f.size / 1024).toFixed(0)} KB</td>
                      <td>{f.embeddable ? <span className="ok">{t('fonts.embeddable')}</span> : <span className="err">{t('fonts.notEmbeddable')}</span>}</td>
                      <td><button type="button" className="icon-btn" title={t('common.delete')} onClick={() => void removeFace(f.id)}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!fam.bundled && fam.faces[0]?.license && <p className="hint license" dir="auto">{fam.faces[0].license.slice(0, 400)}</p>}
          </div>
        )}
      </div>
      {errors.length > 0 && (
        <ul className="err-list">
          {errors.map((e) => <li key={e.file} className="err">{e.file}: {t(`fonts.err.${e.code}`, { defaultValue: e.message })}</li>)}
        </ul>
      )}
    </Modal>
  );
}
