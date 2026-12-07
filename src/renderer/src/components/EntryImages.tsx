/**
 * Illustrations of an entry: imported into the project file, shown after the
 * entry in print with a width (percentage of the column), alignment and caption.
 */
import { useTranslation } from 'react-i18next';
import type { EntryDoc, EntryImage } from '@shared/types';
import { mediaUrl } from '@shared/layout/entryHtml';
import { api } from '../lib/api';
import { TextInput } from './inputs';

export function ImagesCard({ doc, lang, onChange }: { doc: EntryDoc; lang: string; onChange: (images: EntryImage[]) => void }) {
  const { t } = useTranslation();
  const upd = (i: number, patch: Partial<EntryImage>) => onChange(doc.images.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const add = async () => {
    const added = await api('media:import');
    if (added.length) onChange([...doc.images, ...added.map((m) => ({ mediaId: m.id, sizePct: 60, align: 'center' as const, caption: '' }))]);
  };

  return (
    <section className="card">
      <h3>{t('editor.images')}</h3>
      {doc.images.map((img, i) => (
        <div className="image-row" key={`${img.mediaId}-${i}`}>
          <img src={mediaUrl(img.mediaId)} alt={img.caption} className="thumbimg" />
          <div className="image-fields">
            <label className="inline">{t('editor.imageSize')}
              <input type="range" min={15} max={100} step={5} value={img.sizePct} onChange={(e) => upd(i, { sizePct: Number(e.target.value) })} />
              <span className="muted">{img.sizePct}%</span>
            </label>
            <div className="seg">
              {(['start', 'center', 'end'] as const).map((a) => (
                <button key={a} type="button" className={img.align === a ? 'on' : ''} onClick={() => upd(i, { align: a })}>{t(`editor.align.${a}`)}</button>
              ))}
            </div>
            <TextInput lang={lang} value={img.caption} placeholder={t('editor.caption')} aria-label={t('editor.caption')}
              onChange={(v) => upd(i, { caption: v })} />
          </div>
          <button type="button" className="icon-btn" title={t('editor.remove')} onClick={() => onChange(doc.images.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn add" onClick={() => void add()}>＋ {t('editor.addImage')}</button>
    </section>
  );
}
