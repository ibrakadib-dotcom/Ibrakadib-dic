/** Language-aware inputs: each field takes direction and font from its language. */
import { forwardRef, useEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { isRtlLanguage, scriptOf } from '@shared/lang/sortKey';
import type { FieldDef } from '@shared/types';
import { fieldLabel, optionLabel } from '../lib/labels';

interface TextInputProps {
  value: string;
  onChange: (v: string) => void;
  lang?: string;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
  'aria-label'?: string;
  title?: string;
}

/** Text input / auto-growing textarea that sets lang and dir from the content language. */
export const TextInput = forwardRef<HTMLInputElement | HTMLTextAreaElement, TextInputProps>(function TextInput(
  { value, onChange, lang, placeholder, className = '', multiline, ...rest }, ref,
) {
  const dir = lang ? (isRtlLanguage(lang) ? 'rtl' : 'ltr') : 'auto';
  const script = !lang ? '' : scriptOf(lang) === 'Adlm' ? 'adlam' : isRtlLanguage(lang) ? 'arabic' : 'latin';
  const cls = `input ${script ? `script-${script}` : ''} ${className}`;
  const common = { value, lang, dir, placeholder, className: cls, spellCheck: true, ...rest };
  if (multiline) {
    return <AutoTextarea {...common} ref={ref as React.Ref<HTMLTextAreaElement>} onChange={(e) => onChange(e.target.value)} />;
  }
  return <input {...common} ref={ref as React.Ref<HTMLInputElement>} onChange={(e) => onChange(e.target.value)} />;
});

const AutoTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function AutoTextarea(props, ref) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = inner.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return (
    <textarea
      rows={1}
      {...props}
      ref={(el) => {
        inner.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
    />
  );
});

/** Input for an optional or custom field, according to its type. */
export function FieldInput({ def, value, onChange, contentLang }: {
  def: FieldDef; value: string; onChange: (v: string) => void; contentLang: string;
}) {
  const { t, i18n } = useTranslation();
  const label = fieldLabel(def, i18n.language);
  const id = `f-${def.id}`;

  let control: React.ReactNode;
  switch (def.type) {
    case 'select':
      control = (
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {def.options.map((o) => <option key={o} value={o}>{optionLabel(t, def.key, o)}</option>)}
        </select>
      );
      break;
    case 'multiselect': {
      let selected: string[] = [];
      try { selected = value ? (JSON.parse(value) as string[]) : []; } catch { selected = []; }
      const toggle = (o: string) => {
        const next = selected.includes(o) ? selected.filter((x) => x !== o) : [...selected, o];
        onChange(next.length ? JSON.stringify(next) : '');
      };
      control = (
        <div className="chips" role="group" aria-labelledby={`${id}-l`}>
          {def.options.map((o) => (
            <button type="button" key={o} className={`chip ${selected.includes(o) ? 'on' : ''}`} aria-pressed={selected.includes(o)} onClick={() => toggle(o)}>
              {optionLabel(t, def.key, o)}
            </button>
          ))}
        </div>
      );
      break;
    }
    case 'number':
      control = <input id={id} className="input" type="number" value={value} onChange={(e) => onChange(e.target.value)} />;
      break;
    case 'bool':
      control = <input id={id} type="checkbox" checked={value === 'true'} onChange={(e) => onChange(e.target.checked ? 'true' : '')} />;
      break;
    default: {
      // IPA is always Latin script; other text fields follow the headword language.
      const lang = def.key === 'ipa' ? 'en' : contentLang;
      control = <TextInput value={value} onChange={onChange} lang={lang} className={def.key === 'ipa' ? 'ipa' : ''} aria-label={label} />;
    }
  }
  return (
    <label className={`field field-${def.type}`} htmlFor={id}>
      <span className="field-label" id={`${id}-l`}>{label}</span>
      {control}
    </label>
  );
}
