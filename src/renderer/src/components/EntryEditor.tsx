/**
 * Entry editor: headword, entry details, numbered senses (translations,
 * examples, sense-level fields), cross-references and footnotes.
 * Every change goes through `edit()`, which autosaves after a short pause.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ENTRY_STATUSES, RELATION_TYPES, newId, sourceLanguage, targetLanguages,
  type EntryDoc, type FieldDef, type Relation, type RelationType, type Sense,
} from '@shared/types';
import { isValidRoot } from '@shared/lang/arabic/root';
import { formatNumber } from '@shared/lang/numerals';
import { useApp } from '../stores/app';
import { api } from '../lib/api';
import { langName } from '../lib/labels';
import { FieldInput, TextInput } from './inputs';
import { ImagesCard } from './EntryImages';
import { AiPanel } from './ai/AiPanel';

const move = <T,>(arr: T[], i: number, d: number): T[] => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

export function EntryEditor() {
  const { t } = useTranslation();
  const doc = useApp((s) => s.doc);
  const info = useApp((s) => s.info);
  const baseline = useApp((s) => s.baseline);
  const edit = useApp((s) => s.edit);
  const focusTick = useApp((s) => s.focusHeadwordTick);
  const headRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => { if (focusTick) headRef.current?.focus(); }, [focusTick]);

  if (!info) return null;
  if (!doc) return <div className="editor empty-state">{t('editor.noSelection')}</div>;

  const src = sourceLanguage(info.settings);
  const targets = targetLanguages(info.settings);
  const entryFields = info.fields.filter((f) => f.visible && f.level === 'entry');
  const senseFields = info.fields.filter((f) => f.visible && f.level === 'sense');
  const up = (patch: Partial<EntryDoc>) => edit((d) => ({ ...d, ...patch }));
  const upSense = (i: number, fn: (s: Sense) => Sense) => edit((d) => ({ ...d, senses: d.senses.map((s, k) => (k === i ? fn(s) : s)) }));

  return (
    <div className="editor" key={doc.id}>
      <header className="editor-head">
        <TextInput
          ref={headRef}
          className="headword-input"
          lang={src}
          value={doc.headword}
          placeholder={t('editor.headword')}
          aria-label={t('editor.headword')}
          onChange={(v) => up({ headword: v })}
        />
        <label className="homonym" title={t('editor.homonym')}>
          <span className="sr-only">{t('editor.homonym')}</span>
          <input
            className="input"
            type="number"
            min={1}
            max={20}
            value={doc.homonymNo ?? ''}
            placeholder="№"
            onChange={(e) => up({ homonymNo: e.target.value ? Number(e.target.value) : null })}
          />
        </label>
        <div className="status-switch" role="radiogroup" aria-label={t('editor.statusLabel')}>
          {ENTRY_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              role="radio"
              aria-checked={doc.status === st}
              className={`status-btn st-${st} ${doc.status === st ? 'on' : ''}`}
              onClick={() => up({ status: st })}
            >
              {t(`status.${st}`)}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn history-btn" title={t('menu.history')} aria-label={t('menu.history')}
          disabled={!baseline} onClick={() => useApp.getState().setDialog('history')}>🕘</button>
      </header>
      <AiPanel />
      {!baseline && !doc.headword.trim() && <p className="hint">{t('editor.unsavedNew')}</p>}

      <section className="card">
        <h3>{t('editor.details')}</h3>
        <div className="field-grid">
          {info.settings.showRoot && (
            <label className="field">
              <span className="field-label">{t('editor.root')}</span>
              <TextInput lang={src === 'ar' ? 'ar' : src} value={doc.root} onChange={(v) => up({ root: v })} placeholder={src === 'ar' ? 'ك ت ب' : '—'} />
              {doc.root.trim() && !isValidRoot(doc.root) && <span className="warn">{t('editor.rootInvalid')}</span>}
            </label>
          )}
          {entryFields.map((f) => (
            <FieldInput key={f.id} def={f} contentLang={src} value={doc.fields[f.key] ?? ''}
              onChange={(v) => up({ fields: { ...doc.fields, [f.key]: v } })} />
          ))}
          <label className="field" title={t('editor.sortAsHint')}>
            <span className="field-label">{t('editor.sortAs')}</span>
            <TextInput lang={src} value={doc.sortAs} onChange={(v) => up({ sortAs: v })} placeholder="—" />
          </label>
        </div>
      </section>

      <section className="senses">
        {doc.senses.map((s, i) => (
          <SenseEditor
            key={s.id}
            sense={s}
            index={i}
            count={doc.senses.length}
            src={src}
            targets={targets}
            fields={senseFields}
            numerals={src === 'ar' ? 'arabic-indic' : 'western'}
            onChange={(fn) => upSense(i, fn)}
            onMove={(d) => edit((x) => ({ ...x, senses: move(x.senses, i, d) }))}
            onRemove={() => edit((x) => ({ ...x, senses: x.senses.filter((_, k) => k !== i) }))}
          />
        ))}
        <button type="button" className="btn add" onClick={() => useApp.getState().addSense()}>＋ {t('editor.addSense')}</button>
      </section>

      <RelationsEditor doc={doc} src={src} onChange={(relations) => up({ relations })} />

      <section className="card">
        <h3>{t('editor.footnotes')}</h3>
        {doc.footnotes.map((f, i) => (
          <div className="row" key={f.id}>
            <span className="badge">{formatNumber(i + 1, src === 'ar' ? 'arabic-indic' : 'western')}</span>
            <TextInput multiline lang={src} value={f.text} aria-label={t('editor.footnote', { n: i + 1 })}
              onChange={(v) => up({ footnotes: doc.footnotes.map((x) => (x.id === f.id ? { ...x, text: v } : x)) })} />
            <button type="button" className="icon-btn" title={t('editor.remove')}
              onClick={() => up({ footnotes: doc.footnotes.filter((x) => x.id !== f.id) })}>✕</button>
          </div>
        ))}
        <button type="button" className="btn add" onClick={() => up({ footnotes: [...doc.footnotes, { id: newId(), text: '' }] })}>
          ＋ {t('editor.addFootnote')}
        </button>
      </section>

      <ImagesCard doc={doc} lang={src} onChange={(images) => up({ images })} />

      {doc.updatedAt && (
        <p className="meta-line">
          {t('editor.created')}: {new Date(doc.createdAt!).toLocaleString()} · {t('editor.updated')}: {new Date(doc.updatedAt).toLocaleString()}
        </p>
      )}
    </div>
  );
}

function SenseEditor({ sense, index, count, src, targets, fields, numerals, onChange, onMove, onRemove }: {
  sense: Sense; index: number; count: number; src: string; targets: string[]; fields: FieldDef[];
  numerals: 'arabic-indic' | 'western';
  onChange: (fn: (s: Sense) => Sense) => void; onMove: (d: number) => void; onRemove: () => void;
}) {
  const { t } = useTranslation();
  const exampleLangs = [src, ...targets];

  return (
    <section className="card sense">
      <header className="sense-head">
        <h3><span className="sense-no">{formatNumber(index + 1, numerals)}</span> {t('editor.sense', { n: index + 1 })}</h3>
        <div className="tools">
          <button type="button" className="icon-btn" disabled={index === 0} title={t('editor.moveUp')} onClick={() => onMove(-1)}>↑</button>
          <button type="button" className="icon-btn" disabled={index === count - 1} title={t('editor.moveDown')} onClick={() => onMove(1)}>↓</button>
          <button type="button" className="icon-btn danger" disabled={count === 1} title={t('editor.remove')} onClick={onRemove}>✕</button>
        </div>
      </header>

      {fields.length > 0 && (
        <div className="field-grid">
          {fields.map((f) => (
            <FieldInput key={f.id} def={f} contentLang={src} value={sense.fields[f.key] ?? ''}
              onChange={(v) => onChange((s) => ({ ...s, fields: { ...s.fields, [f.key]: v } }))} />
          ))}
        </div>
      )}

      <div className="translations">
        {targets.map((lang) => {
          const list = sense.translations.filter((tr) => tr.lang === lang);
          return (
            <div className="tr-lang" key={lang}>
              <span className="lang-tag" title={langName(t, lang)}>{lang.toUpperCase()}</span>
              <div className="tr-list">
                {(list.length ? list : [{ id: `new-${lang}`, lang, text: '' }]).map((tr) => (
                  <div className="row" key={tr.id}>
                    <TextInput
                      lang={lang}
                      value={tr.text}
                      aria-label={`${t('editor.translations')} — ${langName(t, lang)}`}
                      onChange={(v) => onChange((s) => {
                        const exists = s.translations.some((x) => x.id === tr.id);
                        return {
                          ...s,
                          translations: exists
                            ? s.translations.map((x) => (x.id === tr.id ? { ...x, text: v } : x))
                            : [...s.translations, { id: newId(), lang, text: v }],
                        };
                      })}
                    />
                    {list.length > 1 && (
                      <button type="button" className="icon-btn" title={t('editor.remove')}
                        onClick={() => onChange((s) => ({ ...s, translations: s.translations.filter((x) => x.id !== tr.id) }))}>✕</button>
                    )}
                  </div>
                ))}
              </div>
              <button type="button" className="icon-btn" title={t('editor.addTranslation')}
                onClick={() => onChange((s) => ({ ...s, translations: [...s.translations, { id: newId(), lang, text: '' }] }))}>＋</button>
            </div>
          );
        })}
      </div>

      <details className="sub" open={Boolean(sense.definition)}>
        <summary>{t('editor.definition')}</summary>
        <TextInput multiline lang={src} value={sense.definition} onChange={(v) => onChange((s) => ({ ...s, definition: v }))} />
      </details>

      <div className="examples">
        <h4>{t('editor.examples')}</h4>
        {sense.examples.map((x) => (
          <div className="example" key={x.id}>
            <div className="example-texts">
              {exampleLangs.map((lang) => (
                <div className="row" key={lang}>
                  <span className="lang-tag">{lang.toUpperCase()}</span>
                  <TextInput multiline lang={lang} value={x.texts[lang] ?? ''}
                    onChange={(v) => onChange((s) => ({
                      ...s, examples: s.examples.map((e) => (e.id === x.id ? { ...e, texts: { ...e.texts, [lang]: v } } : e)),
                    }))} />
                </div>
              ))}
            </div>
            <button type="button" className="icon-btn danger" title={t('editor.remove')}
              onClick={() => onChange((s) => ({ ...s, examples: s.examples.filter((e) => e.id !== x.id) }))}>✕</button>
          </div>
        ))}
        <button type="button" className="btn add small"
          onClick={() => onChange((s) => ({ ...s, examples: [...s.examples, { id: newId(), texts: {} }] }))}>
          ＋ {t('editor.addExample')}
        </button>
      </div>
    </section>
  );
}

function RelationsEditor({ doc, src, onChange }: { doc: EntryDoc; src: string; onChange: (r: Relation[]) => void }) {
  const { t } = useTranslation();
  const select = useApp((s) => s.select);
  const upd = (id: string, patch: Partial<Relation>) => onChange(doc.relations.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  return (
    <section className="card">
      <h3>{t('editor.relations')}</h3>
      {doc.relations.map((r) => (
        <div className="row relation" key={r.id}>
          <select className="input rel-type" value={r.type} onChange={(e) => upd(r.id, { type: e.target.value as RelationType })}>
            {RELATION_TYPES.map((rt) => <option key={rt} value={rt}>{t(`relationTypes.${rt}`)}</option>)}
          </select>
          <RelationTarget relation={r} src={src} selfId={doc.id} onPick={(patch) => upd(r.id, patch)} />
          {r.toEntryId ? (
            <button type="button" className="icon-btn" title={t('editor.goTo')} onClick={() => void select(r.toEntryId!)}>↗</button>
          ) : (
            r.toText.trim() && <span className="warn" title={t('editor.relationBroken')}>⚠</span>
          )}
          <button type="button" className="icon-btn danger" title={t('editor.remove')}
            onClick={() => onChange(doc.relations.filter((x) => x.id !== r.id))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn add small"
        onClick={() => onChange([...doc.relations, { id: newId(), type: 'synonym', toEntryId: null, toText: '' }])}>
        ＋ {t('editor.addRelation')}
      </button>
    </section>
  );
}

/** Autocomplete over existing headwords; picking one links by id, so renames propagate. */
function RelationTarget({ relation, src, selfId, onPick }: {
  relation: Relation; src: string; selfId: string; onPick: (p: Partial<Relation>) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ id: string; headword: string; homonymNo: number | null }[]>([]);
  const [hi, setHi] = useState(0);

  useEffect(() => {
    if (!open || !relation.toText.trim()) { setItems([]); return; }
    let live = true;
    const h = setTimeout(() => {
      void api('entries:suggestTargets', relation.toText).then((r) => { if (live) { setItems(r.filter((x) => x.id !== selfId)); setHi(0); } });
    }, 120);
    return () => { live = false; clearTimeout(h); };
  }, [relation.toText, open, selfId]);

  const pick = (it: { id: string; headword: string }) => { onPick({ toEntryId: it.id, toText: it.headword }); setOpen(false); };

  return (
    <div
      className="autocomplete"
      onBlur={() => setTimeout(() => setOpen(false), 150)}
      onKeyDown={(e) => {
        if (!open || !items.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(items.length - 1, h + 1)); }
        if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
        if (e.key === 'Enter') { e.preventDefault(); pick(items[hi]); }
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <TextInput
        lang={src}
        value={relation.toText}
        placeholder={t('editor.relationTarget')}
        className={relation.toEntryId ? 'linked' : ''}
        onChange={(v) => { onPick({ toText: v, toEntryId: null }); setOpen(true); }}
      />
      {open && items.length > 0 && (
        <ul className="ac-list" role="listbox">
          {items.map((it, i) => (
            <li key={it.id} role="option" aria-selected={i === hi} className={i === hi ? 'hi' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(it); }}>
              <span lang={src}>{it.headword}</span>{it.homonymNo ? <sup>{it.homonymNo}</sup> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
