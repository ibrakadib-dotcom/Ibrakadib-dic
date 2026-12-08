/**
 * Bulk editing: find & replace across entries, set one field on many
 * entries at once, or write a text in another script (Latin ⇄ Adlam). Changes are previewed first and applied as one undo step.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  REPLACE_TARGETS, buildMatcher, canConvert, convertScriptInEntry, defaultFindOptions, replaceInEntry, setFieldInEntry,
  type ConvertSpec, type FindOptions, type Hit, type ReplaceTarget, type SetFieldSpec,
} from '@shared/bulk';
import { scriptOf } from '@shared/lang/sortKey';
import { ENTRY_STATUSES, sourceLanguage, targetLanguages, type EntryDoc } from '@shared/types';
import { api } from '../../lib/api';
import { fieldLabel, langName, optionLabel } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

type Tab = 'replace' | 'field' | 'script';
type Scope = 'all' | 'filtered' | 'chapter';
const PREVIEW_LIMIT = 300;

export function BulkEditDialog({ initialTab = 'replace' }: { initialTab?: Tab }) {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info)!;
  const entries = useApp((s) => s.entries);
  const visibleIds = useApp((s) => s.visibleIds);
  const close = () => { if (!busy) useApp.getState().setDialog(null); };
  const [tab, setTab] = useState<Tab>(initialTab);
  const [scope, setScope] = useState<Scope>(visibleIds ? 'filtered' : 'all');
  const [chapter, setChapter] = useState(entries[0]?.chapter ?? '');
  const [fo, setFo] = useState<FindOptions>(defaultFindOptions());
  const [spec, setSpec] = useState<SetFieldSpec>({ target: 'status', value: 'review', mode: 'set', onlyEmpty: false });
  const [conv, setConvState] = useState<ConvertSpec>(() => defaultConvert(info.settings.languages.map((l) => l.code)));
  const setConv = (patch: Partial<ConvertSpec>) => { setConvState((c) => ({ ...c, ...patch })); setPreview(null); };
  const [preview, setPreview] = useState<{ docs: EntryDoc[]; hits: Hit[]; entries: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const lang = i18n.language as 'ar' | 'fr' | 'en';
  const setF = <K extends keyof FindOptions>(k: K, v: FindOptions[K]) => { setFo((o) => ({ ...o, [k]: v })); setPreview(null); };

  const chapters = useMemo(() => [...new Set(entries.map((e) => e.chapter))], [entries]);
  const scopeIds = useMemo(() => {
    if (scope === 'filtered' && visibleIds) return visibleIds;
    if (scope === 'chapter') return entries.filter((e) => e.chapter === chapter).map((e) => e.id);
    return entries.map((e) => e.id);
  }, [scope, visibleIds, entries, chapter]);

  const matcher = useMemo(() => buildMatcher(fo), [fo]);
  const langs = [sourceLanguage(info.settings), ...targetLanguages(info.settings)];

  const run = async (apply: boolean) => {
    setBusy(true); setMsg(null);
    try {
      await useApp.getState().flush();
      const docs = await api('entries:loadAll', scopeIds);
      const changed: EntryDoc[] = [];
      const hits: Hit[] = [];
      for (const d of docs) {
        if (tab === 'replace') {
          if (!(matcher instanceof RegExp)) break;
          const r = replaceInEntry(d, matcher, fo, info.fields);
          if (r.doc) { changed.push(r.doc); hits.push(...r.hits); }
        } else if (tab === 'script') {
          const r = convertScriptInEntry(d, conv, info.fields);
          if (r.doc) { changed.push(r.doc); hits.push(...r.hits); }
        } else {
          const n = setFieldInEntry(d, spec, info.fields);
          if (n) changed.push(n);
        }
      }
      if (!apply) { setPreview({ docs: changed, hits, entries: changed.length }); return; }
      if (!changed.length) return;
      const changes = await api('entries:saveMany', changed);
      useApp.getState().pushBatch(changes, tab);
      await useApp.getState().reloadList();
      const sel = useApp.getState().selectedId;
      if (sel && changed.some((c) => c.id === sel)) await useApp.getState().select(sel);
      setMsg({ ok: true, text: t('bulk.applied', { n: changes.length }) });
      setPreview(null);
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    } finally {
      setBusy(false);
    }
  };

  const fieldDef = spec.target.startsWith('field:') ? info.fields.find((f) => f.key === spec.target.slice(6)) : undefined;
  const valueInput = (() => {
    if (spec.mode === 'clear') return null;
    if (spec.target === 'status') {
      return <select className="input" value={spec.value} onChange={(e) => setSpec({ ...spec, value: e.target.value })} aria-label={t('bulk.value')}>
        {ENTRY_STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}</select>;
    }
    if (fieldDef?.type === 'select') {
      return <select className="input" value={spec.value} onChange={(e) => setSpec({ ...spec, value: e.target.value })} aria-label={t('bulk.value')}>
        <option value="" />{fieldDef.options.map((o) => <option key={o} value={o}>{optionLabel(t, fieldDef.key, o)}</option>)}</select>;
    }
    if (fieldDef?.type === 'bool') {
      return <select className="input" value={spec.value} onChange={(e) => setSpec({ ...spec, value: e.target.value })} aria-label={t('bulk.value')}>
        <option value="true">✓</option><option value="false">✗</option></select>;
    }
    return <input className="input" dir="auto" value={spec.value} onChange={(e) => setSpec({ ...spec, value: e.target.value })} aria-label={t('bulk.value')} />;
  })();

  const err = tab === 'replace' && matcher && !(matcher instanceof RegExp) ? matcher.error : '';
  const canRun = tab === 'replace' ? matcher instanceof RegExp && fo.targets.length > 0
    : tab === 'script' ? canConvert(conv, info.fields)
      : spec.mode === 'clear' || spec.value !== '';
  // Places a text can be converted from / to.
  const slots: [string, string][] = [
    ['headword', t('bulk.targets.headword')],
    ...langs.slice(1).map((l): [string, string] => [`tr:${l}`, `${t('bulk.targets.translation')} — ${langName(t, l)}`]),
    ...langs.map((l): [string, string] => [`ex:${l}`, `${t('bulk.targets.example')} — ${langName(t, l)}`]),
    ...info.fields.filter((f) => f.type === 'text').map((f): [string, string] => [`field:${f.key}`, fieldLabel(f, lang)]),
  ];

  return (
    <Modal wide title={t('bulk.title')} onClose={close}
      footer={<>
        {msg && <span className={msg.ok ? 'ok' : 'err'}>{msg.text}</span>}
        <span className="spacer" />
        <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.close')}</button>
        <button type="button" className="btn" disabled={busy || !canRun} onClick={() => void run(false)}>{t('bulk.preview')}</button>
        <button type="button" className="btn primary" disabled={busy || !canRun || !preview?.docs.length} onClick={() => void run(true)}>
          {t('bulk.apply', { n: preview?.entries ?? 0 })}</button>
      </>}>
      <div className="tabs" role="tablist">
        {(['replace', 'field', 'script'] as Tab[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setPreview(null); }}>{t(`bulk.tabs.${k}`)}</button>
        ))}
      </div>
      <div className="form bulk">
        <div className="row scope-row">
          <span className="field-label">{t('bulk.scope')}</span>
          <div className="seg small" role="radiogroup">
            {(['all', 'filtered', 'chapter'] as Scope[]).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={scope === s} className={scope === s ? 'on' : ''}
                disabled={s === 'filtered' && !visibleIds} onClick={() => { setScope(s); setPreview(null); }}>{t(`bulk.scopes.${s}`)}</button>
            ))}
          </div>
          {scope === 'chapter' && <select className="input tiny" value={chapter} onChange={(e) => { setChapter(e.target.value); setPreview(null); }} aria-label={t('bulk.scopes.chapter')}>
            {chapters.map((c) => <option key={c} value={c}>{c || '؟'}</option>)}</select>}
          <span className="muted">{t('bulk.inScope', { n: scopeIds.length })}</span>
        </div>

        {tab === 'replace' && (<>
          <div className="grid2">
            <label className="field"><span className="field-label">{t('bulk.find')}</span>
              <input className="input" dir="auto" autoFocus value={fo.find} onChange={(e) => setF('find', e.target.value)} /></label>
            <label className="field"><span className="field-label">{t('bulk.replaceWith')}</span>
              <input className="input" dir="auto" value={fo.replace} onChange={(e) => setF('replace', e.target.value)} /></label>
          </div>
          {err && <p className="err">{t('bulk.badPattern')} {err}</p>}
          <div className="chips">
            {REPLACE_TARGETS.map((k: ReplaceTarget) => (
              <label key={k} className={`chip ${fo.targets.includes(k) ? 'on' : ''}`}>
                <input type="checkbox" checked={fo.targets.includes(k)}
                  onChange={(e) => setF('targets', e.target.checked ? [...fo.targets, k] : fo.targets.filter((x) => x !== k))} />{t(`bulk.targets.${k}`)}
              </label>
            ))}
          </div>
          <div className="row wrap">
            <label className="field inline"><span className="field-label">{t('bulk.lang')}</span>
              <select className="input" value={fo.lang} onChange={(e) => setF('lang', e.target.value)}>
                <option value="">{t('bulk.allLangs')}</option>{langs.map((l) => <option key={l} value={l}>{langName(t, l)}</option>)}</select></label>
            <label className="check"><input type="checkbox" checked={fo.ignoreMarks} disabled={fo.regex} onChange={(e) => setF('ignoreMarks', e.target.checked)} /> {t('bulk.ignoreMarks')}</label>
            <label className="check"><input type="checkbox" checked={fo.matchCase} onChange={(e) => setF('matchCase', e.target.checked)} /> {t('bulk.matchCase')}</label>
            <label className="check"><input type="checkbox" checked={fo.wholeWord} onChange={(e) => setF('wholeWord', e.target.checked)} /> {t('bulk.wholeWord')}</label>
            <label className="check"><input type="checkbox" checked={fo.regex} onChange={(e) => setF('regex', e.target.checked)} /> {t('bulk.regex')}</label>
          </div>
        </>)}

        {tab === 'field' && (
          <div className="row wrap">
            <label className="field"><span className="field-label">{t('bulk.field')}</span>
              <select className="input" value={spec.target} onChange={(e) => { const tg = e.target.value; const def = info.fields.find((f) => `field:${f.key}` === tg);
                setSpec({ ...spec, target: tg, value: tg === 'status' ? 'review' : def?.type === 'bool' ? 'true' : '' }); setPreview(null); }}>
                <option value="status">{t('import.t.status')}</option>
                <option value="root">{t('import.t.root')}</option>
                {info.fields.filter((f) => f.type !== 'multiselect').map((f) => <option key={f.key} value={`field:${f.key}`}>{fieldLabel(f, lang)}</option>)}
              </select></label>
            {spec.target !== 'status' && (
              <div className="seg small" role="radiogroup">
                {(['set', 'clear'] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={spec.mode === m} className={spec.mode === m ? 'on' : ''}
                  onClick={() => { setSpec({ ...spec, mode: m }); setPreview(null); }}>{t(`bulk.modes.${m}`)}</button>)}
              </div>
            )}
            {valueInput && <label className="field"><span className="field-label">{t('bulk.value')}</span>{valueInput}</label>}
            {spec.target !== 'status' && spec.mode === 'set' && <label className="check"><input type="checkbox" checked={spec.onlyEmpty} onChange={(e) => setSpec({ ...spec, onlyEmpty: e.target.checked })} /> {t('bulk.onlyEmpty')}</label>}
          </div>
        )}

        {tab === 'script' && (<>
          <p className="muted small">{t('bulk.scriptHint')}</p>
          <div className="row wrap">
            <label className="field"><span className="field-label">{t('bulk.convertFrom')}</span>
              <select className="input" value={conv.from} onChange={(e) => setConv({ from: e.target.value })}>
                {slots.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="field"><span className="field-label">{t('bulk.direction')}</span>
              <select className="input" value={conv.direction} onChange={(e) => setConv({ direction: e.target.value as ConvertSpec['direction'] })}>
                <option value="toAdlam">{t('bulk.toAdlam')}</option><option value="toLatin">{t('bulk.toLatin')}</option></select></label>
            <label className="field"><span className="field-label">{t('bulk.convertTo')}</span>
              <select className="input" value={conv.to} onChange={(e) => setConv({ to: e.target.value })}>
                {slots.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label className="check"><input type="checkbox" checked={conv.onlyEmpty} onChange={(e) => setConv({ onlyEmpty: e.target.checked })} /> {t('bulk.onlyEmptyText')}</label>
          </div>
          {!canConvert(conv, info.fields) && <p className="err">{t('bulk.badSlots')}</p>}
        </>)}

        {preview && (
          <div className="bulk-preview">
            <p className={preview.entries ? 'ok' : 'muted'}>{tab !== 'field'
              ? t('bulk.found', { hits: preview.hits.length, n: preview.entries })
              : t('bulk.willChange', { n: preview.entries })}</p>
            {tab !== 'field' && (
              <table className="hits">
                <tbody>
                  {preview.hits.slice(0, PREVIEW_LIMIT).map((h, i) => (
                    <tr key={i}>
                      <td dir="auto"><b>{h.headword}</b></td>
                      <td className="muted small">{whereLabel(h.where, t)}</td>
                      <td dir="auto"><Diff before={h.before} after={h.after} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {tab === 'field' && <p className="muted small" dir="auto">{preview.docs.slice(0, 60).map((d) => d.headword).join('، ')}{preview.docs.length > 60 ? ' …' : ''}</p>}
            {preview.hits.length > PREVIEW_LIMIT && <p className="muted small">{t('import.more', { n: preview.hits.length - PREVIEW_LIMIT })}</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Default conversion: the first Latin Fula language into the first Adlam one (or the headword into itself). */
function defaultConvert(codes: string[]): ConvertSpec {
  const src = codes[0] ?? '';
  const adlam = codes.find((c) => scriptOf(c) === 'Adlm');
  const latin = codes.find((c) => c.split('-')[0] === 'ff' && !scriptOf(c));
  const slot = (c: string | undefined) => (!c ? 'headword' : c === src ? 'headword' : `tr:${c}`);
  if (adlam && latin) return { from: slot(latin), to: slot(adlam), direction: 'toAdlam', onlyEmpty: true };
  return { from: 'headword', to: codes[1] ? `tr:${codes[1]}` : 'headword', direction: 'toAdlam', onlyEmpty: true };
}

function whereLabel(where: string, t: (k: string, o?: Record<string, unknown>) => string): string {
  const [kind, rest] = where.split(':');
  const [lang, sense] = (rest ?? '').split('#');
  const base = kind.split('#')[0];
  const s = where.includes('#') ? ` ${where.split('#')[1]}` : '';
  if (base === 'translation' || base === 'example') return `${t(`bulk.targets.${base}`)} (${lang})${sense ? ` ${sense}` : ''}`;
  if (base === 'field') return t('bulk.targets.fields');
  return `${t(`bulk.targets.${base}`)}${s}`;
}

/**
 * Before and after side by side, the changed part highlighted in each
 * (inline del/ins would join Arabic letters across the two versions).
 */
function Diff({ before, after }: { before: string; after: string }) {
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  // do not cut inside a letter + its diacritics
  while (a > 0 && /\p{M}/u.test(before[a] ?? '')) a--;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  while (b > 0 && /\p{M}/u.test(before[before.length - b] ?? '')) b--;
  const part = (s: string, Tag: 'del' | 'ins') => (
    <span dir="auto">{s.slice(0, a)}<Tag>{s.slice(a, s.length - b)}</Tag>{s.slice(s.length - b)}</span>
  );
  return <span className="diff">{part(before, 'del')}<span className="arrow" aria-hidden="true"> → </span>{part(after, 'ins')}</span>;
}
