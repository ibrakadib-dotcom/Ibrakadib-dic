/**
 * Arabic virtual keyboard with vowel marks (tashkil), hamza forms and
 * Arabic punctuation. Keys insert at the caret of the last focused text
 * field using insertText, so native undo and React state both stay correct.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../stores/app';

let lastField: HTMLInputElement | HTMLTextAreaElement | null = null;

const MARKS: [string, string][] = [
  ['َ', 'فتحة'], ['ً', 'تنوين فتح'], ['ُ', 'ضمة'], ['ٌ', 'تنوين ضم'],
  ['ِ', 'كسرة'], ['ٍ', 'تنوين كسر'], ['ْ', 'سكون'], ['ّ', 'شدة'], ['ٰ', 'ألف خنجرية'],
];
const HAMZA = ['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ', 'ٱ', 'ى', 'ة'];
const PUNCT = ['،', '؛', '؟', '«', '»', 'ـ', '٪', '﴿', '﴾', '…'];
const DIGITS = ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'];
const ROWS = [
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج', 'د'],
  ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
  ['ئ', 'ء', 'ؤ', 'ر', 'لا', 'ى', 'ة', 'و', 'ز', 'ظ', 'ذ'],
];

function insert(text: string): void {
  const el = (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement)
    ? document.activeElement : lastField;
  if (!el || !el.isConnected) return;
  el.focus();
  // insertText goes through the browser's editing pipeline: React sees an input event and Ctrl+Z works.
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

export function ArabicKeyboard() {
  const { t } = useTranslation();
  const toggle = useApp((s) => s.toggle);

  useEffect(() => {
    const track = (e: FocusEvent) => {
      const el = e.target;
      if ((el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type)) || el instanceof HTMLTextAreaElement) lastField = el;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, []);

  const key = (ch: string, label?: string, title?: string, cls = '') => (
    <button
      key={ch + (label ?? '')}
      type="button"
      className={`key ${cls}`}
      title={title}
      lang="ar"
      onMouseDown={(e) => e.preventDefault() /* keep focus in the text field */}
      onClick={() => insert(ch)}
    >
      {label ?? ch}
    </button>
  );

  return (
    <div className="arabic-keyboard" dir="rtl" role="group" aria-label={t('keyboard.title')}>
      <div className="kb-head">
        <strong>{t('keyboard.title')}</strong>
        <button type="button" className="icon-btn" title={t('keyboard.close')} onClick={() => toggle('showKeyboard')}>✕</button>
      </div>
      <div className="kb-groups">
        <div className="kb-group"><span>{t('keyboard.marks')}</span>{MARKS.map(([m, name]) => key(m, `◌${m}`, name, 'mark'))}</div>
        <div className="kb-group"><span>{t('keyboard.hamza')}</span>{HAMZA.map((h) => key(h))}</div>
        <div className="kb-group"><span>{t('keyboard.punct')}</span>{PUNCT.map((p) => key(p))}{DIGITS.map((d) => key(d))}</div>
      </div>
      <div className="kb-letters">
        {ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => key(l))}</div>)}
        <div className="kb-row">{key(' ', '⎵', 'space', 'space')}{key('‌', 'ZWNJ', 'zero-width non-joiner', 'small')}</div>
      </div>
    </div>
  );
}
