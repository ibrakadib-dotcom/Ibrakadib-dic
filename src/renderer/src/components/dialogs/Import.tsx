/**
 * Import wizard: CSV / Excel / Word → entries.
 *   1. Source   pick the file; sheet (Excel), how to split paragraphs (Word), header row.
 *   2. Columns  match every column to an entry field (guessed from the headers).
 *   3. Preview  the entries that will be created, every problem with its row
 *               number, duplicates and what to do with them. Import = one undo step.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DUP_POLICIES, columnName, convertGrid, defaultImportOptions, guessMapping, looksLikeHeader, newLanguages,
  type ImportContext, type ImportIssue, type ImportOptions, type SenseSplit, type Target,
} from '@shared/import/mapping';
import { docxToGrid, suggestDocxSplit, type DocxSplit, type Grid, type ImportSource } from '@shared/import/readers';
import { ENTRY_STATUSES, RELATION_TYPES, sourceLanguage, targetLanguages, type EntryDoc } from '@shared/types';
import type { CommitResult } from '@shared/import/mapping';
import { api } from '../../lib/api';
import { fieldLabel, langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

type Step = 'source' | 'columns' | 'preview' | 'done';
const SEPARATORS = ['\t', ' : ', ' = ', ' - ', ' – ', '|', ';', ','];
const sepLabel = (s: string) => (s === '\t' ? 'Tab ⇥' : `«${s}»`);
const PREVIEW_LIMIT = 300;
const OTHER_LANGS = ['ar', 'fr', 'en', 'ff', 'ff-Adlm', 'ff-Arab', 'es', 'de', 'it', 'tr', 'fa', 'ur', 'ru', 'zh'];

export function ImportDialog() {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info)!;
  const entries = useApp((s) => s.entries);
  const close = () => { if (!busy) useApp.getState().setDialog(null); };
  const [step, setStep] = useState<Step>('source');
  const [src, setSrc] = useState<ImportSource | null>(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(0);
  const [split, setSplit] = useState<DocxSplit>({ mode: 'tables' });
  const [opts, setOpts] = useState<ImportOptions>(defaultImportOptions());
  const [mapping, setMapping] = useState<Target[]>([]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | 'issues' | 'dups'>('all');
  const [result, setResult] = useState<CommitResult | null>(null);
  const setOpt = <K extends keyof ImportOptions>(k: K, v: ImportOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  const ctx: ImportContext = useMemo(() => ({
    settings: info.settings, fields: info.fields,
    existing: entries.map((e) => ({ id: e.id, headword: e.headword, homonymNo: e.homonymNo })),
  }), [info.settings, info.fields, entries]);

  const grid: Grid | null = useMemo(() => {
    if (!src) return null;
    if (src.kind === 'docx' && src.docx) return docxToGrid(src.docx, split);
    return src.grids[sheet] ?? null;
  }, [src, sheet, split]);

  /** New grid (file, sheet or split changed): guess the header row and the columns again. */
  const reguess = (g: Grid | null) => {
    if (!g) return;
    const header = looksLikeHeader(g.rows, ctx);
    setOpts((o) => ({ ...o, headerRow: header }));
    setMapping(guessMapping(g.rows, ctx, header));
  };

  const open = async () => {
    setError('');
    const r = await api('import:open');
    if (!r) return;
    if ('error' in r) { setError(t(`import.err.${r.code}`, { defaultValue: r.error })); return; }
    setSrc(r);
    setSheet(0);
    if (r.kind === 'docx' && r.docx) {
      const s = suggestDocxSplit(r.docx);
      setSplit(s);
      reguess(docxToGrid(r.docx, s));
    } else reguess(r.grids[0] ?? null);
  };

  const converted = useMemo(() => (grid && step !== 'source' ? convertGrid(grid.rows, mapping, opts, ctx) : null), [grid, mapping, opts, ctx, step]);
  const addLangs = useMemo(() => newLanguages(mapping, info.settings), [mapping, info.settings]);

  const commit = async () => {
    if (!converted) return;
    setBusy(true); setError('');
    try {
      await useApp.getState().flush();
      const { result: res, info: next } = await api('import:commit', {
        drafts: converted.drafts, policy: opts.duplicates, newOptions: converted.newOptions, newLanguages: addLangs,
      });
      useApp.getState().pushBatch(res.changes, 'import');
      await useApp.getState().setInfo(next);
      await useApp.getState().reloadList();
      setResult(res);
      setStep('done');
    } catch (e) {
      setError(String((e as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };

  const src0 = sourceLanguage(info.settings);
  const targets = targetLanguages(info.settings);
  const lang = i18n.language as 'ar' | 'fr' | 'en';
  const targetOptions = (
    <>
      <option value="ignore">{t('import.t.ignore')}</option>
      <optgroup label={t('import.g.entry')}>
        {['headword', 'root', 'sortAs', 'homonym', 'status', 'footnote'].map((k) => <option key={k} value={k}>{t(`import.t.${k}`)}</option>)}
      </optgroup>
      <optgroup label={t('import.g.sense')}>
        {[...targets, ...OTHER_LANGS.filter((l) => l !== src0 && !targets.includes(l))].map((l) => (
          <option key={l} value={`tr:${l}`}>{t('import.t.translation', { lang: langName(t, l) })}{targets.includes(l) ? '' : ' ＋'}</option>
        ))}
        <option value="definition">{t('import.t.definition')}</option>
        {[src0, ...targets].map((l) => <option key={l} value={`ex:${l}`}>{t('import.t.example', { lang: langName(t, l) })}</option>)}
      </optgroup>
      <optgroup label={t('import.g.fields')}>
        {info.fields.map((f) => <option key={f.key} value={`field:${f.key}`}>{fieldLabel(f, lang)}</option>)}
      </optgroup>
      <optgroup label={t('import.g.relations')}>
        {RELATION_TYPES.map((r) => <option key={r} value={`rel:${r}`}>{t(`relationTypes.${r}`)}</option>)}
      </optgroup>
    </>
  );

  const width = grid ? Math.max(0, ...grid.rows.slice(0, 50).map((r) => r.length)) : 0;
  const headerCells = grid && opts.headerRow ? grid.rows[0] ?? [] : [];
  const body = grid ? grid.rows.slice(opts.headerRow ? 1 : 0) : [];
  const samples = (c: number) => body.map((r) => r[c] ?? '').filter((v) => v.trim()).slice(0, 3);

  const issueText = (x: ImportIssue) => t(`import.issue.${x.code}`, { detail: x.detail, lang: langName(t, x.detail) });
  const issuesByRow = useMemo(() => {
    const m = new Map<number, ImportIssue[]>();
    for (const x of converted?.issues ?? []) m.set(x.row, [...(m.get(x.row) ?? []), x]);
    return m;
  }, [converted]);

  const shownDrafts = useMemo(() => {
    const all = converted?.drafts ?? [];
    if (filter === 'dups') return all.filter((d) => d.dupOf || d.rows.length > 1);
    if (filter === 'issues') return all.filter((d) => d.rows.some((r) => issuesByRow.has(r)));
    return all;
  }, [converted, filter, issuesByRow]);

  const s = converted?.stats;
  const canNext = step === 'source' ? !!grid && grid.rows.length > 0 : step === 'columns' ? mapping.includes('headword') : true;

  return (
    <Modal wide title={t('import.title')} onClose={close}
      footer={<>
        {error && <span className="err">{error}</span>}
        <span className="spacer" />
        {step === 'done'
          ? <button type="button" className="btn primary" onClick={close}>{t('common.close')}</button>
          : <>
            <button type="button" className="btn" onClick={close} disabled={busy}>{t('common.cancel')}</button>
            {step !== 'source' && <button type="button" className="btn" disabled={busy} onClick={() => setStep(step === 'preview' ? 'columns' : 'source')}>{t('import.back')}</button>}
            {step !== 'preview'
              ? <button type="button" className="btn primary" disabled={!canNext} onClick={() => setStep(step === 'source' ? 'columns' : 'preview')}>{t('import.next')}</button>
              : <button type="button" className="btn primary" disabled={busy || !converted?.drafts.length} onClick={() => void commit()}>
                {busy ? t('export.working') : t('import.run', { n: converted?.drafts.length ?? 0 })}</button>}
          </>}
      </>}>
      <ol className="steps">
        {(['source', 'columns', 'preview'] as Step[]).map((k, i) => (
          <li key={k} className={step === k ? 'on' : (['source', 'columns', 'preview', 'done'].indexOf(step) > i ? 'done' : '')}>{i + 1}. {t(`import.steps.${k}`)}</li>
        ))}
      </ol>

      {step === 'source' && (
        <div className="form import-source">
          <div className="row">
            <button type="button" className="btn primary" onClick={() => void open()}>{t('import.choose')}</button>
            {src && <span className="file-badge">{src.name} <em>{src.kind.toUpperCase()}{src.encoding ? ` · ${src.encoding}` : ''}{src.delimiter ? ` · ${sepLabel(src.delimiter)}` : ''}</em></span>}
          </div>
          <p className="hint">{t('import.sourceHint')}</p>

          {src && src.grids.length > 1 && (
            <label className="field"><span className="field-label">{t('import.sheet')}</span>
              <select className="input" value={sheet} onChange={(e) => { const i = Number(e.target.value); setSheet(i); reguess(src.grids[i]); }}>
                {src.grids.map((g, i) => <option key={i} value={i}>{g.name} ({g.rows.length})</option>)}
              </select></label>
          )}

          {src?.kind === 'docx' && src.docx && (
            <fieldset>
              <legend>{t('import.wordSplit')}</legend>
              <div className="seg" role="radiogroup">
                {(['tables', 'bold', 'separator'] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={split.mode === m} className={split.mode === m ? 'on' : ''}
                    disabled={m === 'tables' && !src.docx!.tables.length}
                    onClick={() => { const ns: DocxSplit = m === 'separator' ? { mode: m, separator: '\t', firstOnly: false } : { mode: m }; setSplit(ns); reguess(docxToGrid(src.docx!, ns)); }}>
                    {t(`import.split.${m}`)}
                  </button>
                ))}
              </div>
              {split.mode === 'separator' && (
                <div className="row">
                  <select className="input" value={split.separator} aria-label={t('import.separator')}
                    onChange={(e) => { const ns = { ...split, separator: e.target.value }; setSplit(ns); reguess(docxToGrid(src.docx!, ns)); }}>
                    {SEPARATORS.map((x) => <option key={x} value={x}>{sepLabel(x)}</option>)}
                  </select>
                  <label className="check"><input type="checkbox" checked={split.firstOnly}
                    onChange={(e) => { const ns = { ...split, firstOnly: e.target.checked }; setSplit(ns); reguess(docxToGrid(src.docx!, ns)); }} /> {t('import.firstOnly')}</label>
                </div>
              )}
              <p className="hint">{t(`import.split.${split.mode}Hint`)}</p>
            </fieldset>
          )}

          {grid && (
            <>
              <label className="check"><input type="checkbox" checked={opts.headerRow}
                onChange={(e) => { setOpt('headerRow', e.target.checked); setMapping(guessMapping(grid.rows, ctx, e.target.checked)); }} /> {t('import.headerRow')}</label>
              <div className="grid-preview" dir="auto">
                <table>
                  <thead><tr><th />{Array.from({ length: width }, (_, c) => <th key={c}>{columnName(c)}</th>)}</tr></thead>
                  <tbody>
                    {grid.rows.slice(0, 12).map((r, i) => (
                      <tr key={i} className={i === 0 && opts.headerRow ? 'hdr' : ''}>
                        <th>{i + 1}</th>
                        {Array.from({ length: width }, (_, c) => <td key={c} dir="auto">{r[c] ?? ''}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">{t('import.rows', { n: grid.rows.length - (opts.headerRow ? 1 : 0) })}</p>
            </>
          )}
        </div>
      )}

      {step === 'columns' && grid && (
        <div className="form">
          <p className="hint">{t('import.columnsHint')}</p>
          <table className="map-table">
            <thead><tr><th>{t('import.column')}</th><th>{t('import.samples')}</th><th>{t('import.target')}</th></tr></thead>
            <tbody>
              {Array.from({ length: width }, (_, c) => (
                <tr key={c} className={mapping[c] && mapping[c] !== 'ignore' ? 'mapped' : ''}>
                  <td><b>{columnName(c)}</b> {headerCells[c] && <span dir="auto">{headerCells[c]}</span>}</td>
                  <td className="samples">{samples(c).map((v, k) => <span key={k} dir="auto">{v}</span>)}</td>
                  <td>
                    <select className="input" value={mapping[c] ?? 'ignore'} aria-label={`${t('import.target')} ${columnName(c)}`}
                      onChange={(e) => setMapping((m) => { const n = [...m]; while (n.length <= c) n.push('ignore'); n[c] = e.target.value; return n; })}>
                      {targetOptions}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!mapping.includes('headword') && <p className="warn-box">{t('import.needHeadword')}</p>}
          {addLangs.length > 0 && <p className="hint">{t('import.addLangs', { langs: addLangs.map((l) => langName(t, l)).join('، ') })}</p>}

          <fieldset>
            <legend>{t('import.options')}</legend>
            <label className="check"><input type="checkbox" checked={opts.continuation} onChange={(e) => setOpt('continuation', e.target.checked)} /> {t('import.continuation')}</label>
            <label className="field"><span className="field-label">{t('import.senseSplit')}</span>
              <select className="input" value={opts.senseSplit} onChange={(e) => setOpt('senseSplit', e.target.value as SenseSplit)}>
                {(['numbers', 'semicolon', 'none'] as SenseSplit[]).map((k) => <option key={k} value={k}>{t(`import.senseSplits.${k}`)}</option>)}
              </select></label>
            <label className="field"><span className="field-label">{t('import.status')}</span>
              <select className="input" value={opts.status} onChange={(e) => setOpt('status', e.target.value as ImportOptions['status'])}>
                {ENTRY_STATUSES.map((k) => <option key={k} value={k}>{t(`status.${k}`)}</option>)}
              </select></label>
          </fieldset>
        </div>
      )}

      {step === 'preview' && converted && s && (
        <div className="form import-preview">
          <div className="stat-chips">
            <span className="chip on">{t('import.s.entries', { n: s.entries })}</span>
            <span className="chip">{t('import.s.senses', { n: s.senses })}</span>
            {s.mergedInFile > 0 && <span className="chip">{t('import.s.mergedInFile', { n: s.mergedInFile })}</span>}
            {s.inProject > 0 && <span className="chip warn">{t('import.s.inProject', { n: s.inProject })}</span>}
            {s.errors > 0 && <span className="chip err">{t('import.s.errors', { n: s.errors })}</span>}
            {s.warnings > 0 && <span className="chip warn">{t('import.s.warnings', { n: s.warnings })}</span>}
          </div>

          <fieldset>
            <legend>{t('import.duplicates')}</legend>
            <div className="seg" role="radiogroup">
              {DUP_POLICIES.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={opts.duplicates === p} className={opts.duplicates === p ? 'on' : ''} onClick={() => setOpt('duplicates', p)}>
                  {t(`import.dup.${p}`)}
                </button>
              ))}
            </div>
            <p className="hint">{t(`import.dup.${opts.duplicates}Hint`)}</p>
          </fieldset>

          <div className="import-panes">
            <div className="import-drafts">
              <div className="seg small" role="radiogroup">
                {(['all', 'issues', 'dups'] as const).map((f) => (
                  <button key={f} type="button" role="radio" aria-checked={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{t(`import.filter.${f}`)}</button>
                ))}
              </div>
              <ul className="draft-list">
                {shownDrafts.slice(0, PREVIEW_LIMIT).map((d) => (
                  <li key={d.doc.id} className={d.dupOf ? 'dup' : ''}>
                    <span className="rowno">{d.rows.join('، ')}</span>
                    <DraftLine doc={d.doc} />
                    {d.dupOf && <em className={`badge ${d.dupKind}`}>{t(`import.dupKind.${d.dupKind}`)}</em>}
                  </li>
                ))}
              </ul>
              {shownDrafts.length > PREVIEW_LIMIT && <p className="muted small">{t('import.more', { n: shownDrafts.length - PREVIEW_LIMIT })}</p>}
            </div>
            <div className="import-issues">
              <h4>{t('import.issues')}</h4>
              {converted.issues.length === 0 && <p className="ok">{t('import.noIssues')}</p>}
              <ul>
                {converted.issues.slice(0, 1000).map((x, i) => (
                  <li key={i} className={x.level}>
                    <span className="rowno">{t('import.row', { n: x.row })}{x.column !== undefined && x.column >= 0 ? ` · ${columnName(x.column)}` : ''}</span>
                    <span dir="auto">{issueText(x)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <div className="form import-done">
          <p className="ok big">✓ {t('import.done', { added: result.added, merged: result.merged + result.replaced, skipped: result.skipped })}</p>
          <p className="hint">{t('import.undoHint')}</p>
        </div>
      )}
    </Modal>
  );
}

/** One-line summary of a draft entry: headword, root, translations of each sense. */
function DraftLine({ doc }: { doc: EntryDoc }) {
  const senses = doc.senses.map((s) => [s.definition, ...s.translations.map((x) => x.text)].filter(Boolean).join(' / ')).filter(Boolean);
  return (
    <span className="draft-line">
      <b dir="auto">{doc.headword}{doc.homonymNo ? <sup>{doc.homonymNo}</sup> : null}</b>
      {doc.root && <span className="muted" dir="rtl">{doc.root}</span>}
      <span className="draft-senses" dir="auto">{senses.map((x, i) => (senses.length > 1 ? `${i + 1}. ${x}` : x)).join('   ')}</span>
    </span>
  );
}
