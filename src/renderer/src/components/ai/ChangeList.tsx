/**
 * The changes of an AI suggestion, for review: each one can be kept or left out,
 * and its new value edited before it is accepted.
 */
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { formatNumber } from '@shared/lang/numerals';
import type { Change } from '@shared/ai/tasks';
import type { FieldDef } from '@shared/types';
import { fieldLabel, langName, optionLabel } from '../../lib/labels';

export interface ReviewedChange extends Change { keep: boolean }

/** Human label of a change path, e.g. «المعنى ٢ · الترجمة (الفرنسية)». */
export function describePath(path: string, t: TFunction, fields: FieldDef[], ui: string): string {
  const n = (i: number) => formatNumber(i + 1, ui === 'ar' ? 'arabic-indic' : 'western');
  if (path === 'headword') return t('editor.headword');
  if (path === 'root') return t('editor.root');
  if (path.startsWith('field:')) {
    const f = fields.find((x) => x.key === path.slice(6));
    return f ? fieldLabel(f, ui) : path.slice(6);
  }
  if (path.startsWith('rel+:')) return t(`ai.newRel.${path.slice(5)}`);
  const m = /^s(\d+)\.(def|tr:([\w-]+)|ex(\d+):([\w-]+)|ex\+)$/.exec(path);
  if (!m) return path;
  const sense = t('ai.sense', { n: n(Number(m[1])) });
  if (m[2] === 'def') return `${sense} · ${t('editor.definition')}`;
  if (m[3]) return `${sense} · ${t('ai.translationIn', { lang: langName(t, m[3]) })}`;
  if (m[4]) return `${sense} · ${t('ai.exampleN', { n: n(Number(m[4])) })} (${langName(t, m[5])})`;
  return `${sense} · ${t('ai.newExample')}`;
}

/** Display form of a value (select codes become their labels, new examples their texts). */
function shown(c: Change, t: TFunction, v: string): string {
  if (c.path.startsWith('field:') && v) return optionLabel(t, c.path.slice(6), v);
  return v;
}

export function ChangeList({ changes, fields, onChange, readOnly }: {
  changes: ReviewedChange[]; fields: FieldDef[]; onChange: (next: ReviewedChange[]) => void; readOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const set = (i: number, patch: Partial<ReviewedChange>) => onChange(changes.map((c, k) => (k === i ? { ...c, ...patch } : c)));

  return (
    <ul className="change-list">
      {changes.map((c, i) => {
        const field = c.path.startsWith('field:') ? fields.find((f) => f.key === c.path.slice(6)) : undefined;
        const isSelect = field && (field.type === 'select');
        let exTexts: Record<string, string> | null = null;
        if (c.path.endsWith('.ex+')) { try { exTexts = JSON.parse(c.after) as Record<string, string>; } catch { exTexts = {}; } }
        return (
          <li key={`${c.path}-${i}`} className={c.keep ? 'on' : 'off'}>
            <label className="change-head">
              <input type="checkbox" checked={c.keep} disabled={readOnly} onChange={(e) => set(i, { keep: e.target.checked })} />
              <span className="change-path">{describePath(c.path, t, fields, i18n.language)}</span>
            </label>
            {c.note && <p className="change-note" dir="auto">{c.note}</p>}
            <div className="change-values">
              {c.before && <span className="before" dir="auto">{shown(c, t, c.before)}</span>}
              {c.before && <span className="arrow" aria-hidden>←</span>}
              {exTexts ? (
                <span className="after ex">
                  {Object.entries(exTexts).map(([lang, text]) => (
                    <label key={lang}><span className="lang-tag">{lang.toUpperCase()}</span>
                      <input className="input" dir="auto" lang={lang} value={text} disabled={readOnly || !c.keep}
                        onChange={(e) => set(i, { after: JSON.stringify({ ...exTexts, [lang]: e.target.value }) })} /></label>
                  ))}
                </span>
              ) : isSelect ? (
                <select className="input after" value={c.after} disabled={readOnly || !c.keep} onChange={(e) => set(i, { after: e.target.value })}>
                  {field!.options.map((o) => <option key={o} value={o}>{optionLabel(t, field!.key, o)}</option>)}
                </select>
              ) : (
                <input className="input after" dir="auto" value={c.after} disabled={readOnly || !c.keep}
                  aria-label={describePath(c.path, t, fields, i18n.language)} onChange={(e) => set(i, { after: e.target.value })} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export const toReviewed = (changes: Change[]): ReviewedChange[] => changes.map((c) => ({ ...c, keep: true }));
export const kept = (changes: ReviewedChange[]): Change[] => changes.filter((c) => c.keep && c.after.trim()).map(({ keep: _k, ...c }) => c);
