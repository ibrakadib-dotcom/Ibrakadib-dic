/** Project settings: general info, languages, sorting rules and fields. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { newId, type FieldDef, type FieldType, type ProjectSettings } from '@shared/types';
import { CONTENT_LANGS } from '../../i18n';
import { api } from '../../lib/api';
import { fieldLabel, langName } from '../../lib/labels';
import { useApp } from '../../stores/app';
import { Modal } from './Modal';

type Tab = 'general' | 'languages' | 'sorting' | 'fields';

export function SettingsDialog() {
  const { t, i18n } = useTranslation();
  const info = useApp((s) => s.info)!;
  const close = () => useApp.getState().setDialog(null);
  const [tab, setTab] = useState<Tab>('general');
  const [s, setS] = useState<ProjectSettings>(info.settings);
  const [fields, setFields] = useState<FieldDef[]>(info.fields);
  const [error, setError] = useState('');

  const src = s.languages.find((l) => l.role === 'source')?.code ?? 'ar';
  const tg = s.languages.filter((l) => l.role === 'target').sort((a, b) => a.position - b.position).map((l) => l.code);

  const setLangs = (source: string, t1: string, t2: string) =>
    setS({ ...s, languages: [source, t1, t2].filter(Boolean).map((code, i) => ({ code, role: i === 0 ? 'source' : 'target', position: i })) });

  const save = async () => {
    const codes = s.languages.map((l) => l.code);
    if (new Set(codes).size !== codes.length) { setError(t('project.errorSame')); return; }
    const app = useApp.getState();
    await app.flush();
    await api('project:saveFields', fields);
    const next = await api('project:updateSettings', s);
    await app.setInfo(next);
    if (app.selectedId) { const id = app.selectedId; useApp.setState({ selectedId: null }); await app.select(id); }
    close();
  };

  const langSelect = (value: string, set: (v: string) => void, optional = false) => (
    <select className="input" value={value} onChange={(e) => set(e.target.value)}>
      {optional && <option value="">{t('project.none')}</option>}
      {CONTENT_LANGS.map((l) => <option key={l} value={l}>{langName(t, l)}</option>)}
    </select>
  );

  const updField = (id: string, patch: Partial<FieldDef>) => setFields(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));

  return (
    <Modal wide title={t('settings.title')} onClose={close}
      footer={<>
        {error && <span className="err">{error}</span>}
        <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" onClick={() => void save()}>{t('settings.save')}</button>
      </>}>
      <div className="tabs" role="tablist">
        {(['general', 'languages', 'sorting', 'fields'] as Tab[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t(`settings.tabs.${k}`)}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <div className="form">
          <label className="field"><span className="field-label">{t('project.title')}</span>
            <input className="input" dir="auto" value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} /></label>
          <label className="field"><span className="field-label">{t('project.author')}</span>
            <input className="input" dir="auto" value={s.author} onChange={(e) => setS({ ...s, author: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={s.showRoot} onChange={(e) => setS({ ...s, showRoot: e.target.checked })} /> {t('settings.showRoot')}</label>
        </div>
      )}

      {tab === 'languages' && (
        <div className="form">
          <label className="field"><span className="field-label">{t('project.source')}</span>{langSelect(src, (v) => setLangs(v, tg[0] ?? '', tg[1] ?? ''))}</label>
          <label className="field"><span className="field-label">{t('project.target1')}</span>{langSelect(tg[0] ?? '', (v) => setLangs(src, v, tg[1] ?? ''))}</label>
          <label className="field"><span className="field-label">{t('project.target2')}</span>{langSelect(tg[1] ?? '', (v) => setLangs(src, tg[0] ?? '', v), true)}</label>
        </div>
      )}

      {tab === 'sorting' && (
        <div className="form">
          <p className="hint">{t('settings.resortNote')}</p>
          <fieldset><legend>{t('settings.sortMode')}</legend>
            {(['alphabetical', 'root'] as const).map((m) => (
              <label className="check" key={m}><input type="radio" checked={s.sortMode === m} onChange={() => setS({ ...s, sortMode: m })} /> {t(`toolbar.sort.${m}`)}</label>
            ))}
          </fieldset>
          <label className="check"><input type="checkbox" checked={s.ignoreArticle} onChange={(e) => setS({ ...s, ignoreArticle: e.target.checked })} /> {t('settings.ignoreArticle')}</label>
          <fieldset><legend>{t('settings.hamzaMode')}</legend>
            {(['carrier', 'alif'] as const).map((m) => (
              <label className="check" key={m}><input type="radio" checked={s.hamzaMode === m} onChange={() => setS({ ...s, hamzaMode: m })} /> {t(`settings.hamza.${m}`)}</label>
            ))}
          </fieldset>
          <fieldset><legend>{t('settings.taMarbuta')}</legend>
            {(['ta', 'ha'] as const).map((m) => (
              <label className="check" key={m}><input type="radio" checked={s.taMarbuta === m} onChange={() => setS({ ...s, taMarbuta: m })} /> {t(`settings.ta.${m}`)}</label>
            ))}
          </fieldset>
          <label className="check"><input type="checkbox" checked={s.backwardAccents} onChange={(e) => setS({ ...s, backwardAccents: e.target.checked })} /> {t('settings.backwardAccents')}</label>
        </div>
      )}

      {tab === 'fields' && (
        <div className="fields-editor">
          <p className="hint">{t('settings.fieldsHelp')}</p>
          <table>
            <tbody>
              {fields.map((f, i) => (
                <tr key={f.id}>
                  <td><input type="checkbox" aria-label={t('settings.visible')} checked={f.visible} onChange={(e) => updField(f.id, { visible: e.target.checked })} /></td>
                  <td>
                    {f.builtin ? <span>{fieldLabel(f, i18n.language)} <small className="muted">({t('settings.builtin')})</small></span> : (
                      <input className="input" dir="auto" value={f.labels[i18n.language as 'ar'] ?? ''} placeholder={t('settings.fieldLabel')}
                        onChange={(e) => updField(f.id, { labels: { ...f.labels, [i18n.language]: e.target.value } })} />
                    )}
                  </td>
                  <td>
                    {f.builtin ? t(`settings.type.${f.type}`) : (
                      <select className="input" value={f.type} onChange={(e) => updField(f.id, { type: e.target.value as FieldType })}>
                        {(['text', 'select', 'multiselect', 'number', 'bool'] as FieldType[]).map((ty) => <option key={ty} value={ty}>{t(`settings.type.${ty}`)}</option>)}
                      </select>
                    )}
                  </td>
                  <td>
                    {f.builtin ? t(`settings.level.${f.level}`) : (
                      <select className="input" value={f.level} onChange={(e) => updField(f.id, { level: e.target.value as FieldDef['level'] })}>
                        <option value="entry">{t('settings.level.entry')}</option>
                        <option value="sense">{t('settings.level.sense')}</option>
                      </select>
                    )}
                  </td>
                  <td>
                    {(f.type === 'select' || f.type === 'multiselect') && (
                      <input className="input" dir="auto" title={t('settings.options')} placeholder={t('settings.options')}
                        defaultValue={f.options.join('، ')}
                        onBlur={(e) => updField(f.id, { options: e.target.value.split(/[,،]/).map((x) => x.trim()).filter(Boolean) })} />
                    )}
                  </td>
                  <td className="nowrap">
                    <button type="button" className="icon-btn" disabled={i === 0} onClick={() => { const a = [...fields]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setFields(a); }}>↑</button>
                    {!f.builtin && <button type="button" className="icon-btn danger" onClick={() => setFields(fields.filter((x) => x.id !== f.id))}>✕</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="btn add" onClick={() => setFields([...fields, {
            id: newId(), key: newId().slice(0, 8), labels: { ar: '', fr: '', en: '' }, type: 'text', options: [],
            level: 'entry', builtin: false, visible: true, position: fields.length,
          }])}>＋ {t('settings.addField')}</button>
        </div>
      )}
    </Modal>
  );
}
