/**
 * On-screen keyboard with two layouts:
 *  - Arabic: vowel marks (tashkil), hamza forms, Arabic punctuation and digits;
 *  - Fulfulde / Pular: the letters ɓ ɗ ɲ ŋ ƴ (and ñ), capitals, apostrophe.
 * The layout follows the language of the field being edited (a Fulfulde
 * translation shows the Fulfulde keys) and can be switched by hand.
 * Keys insert at the caret of the last focused text field using insertText,
 * so native undo and React state both stay correct.
 *
 * Typing Fulfulde from the physical keyboard («b;» → ɓ…) is handled by
 * installFulfuldeTyping below.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FF_POSTFIX_HELP, ffPostfix } from '@shared/lang/fulfulde';
import { useApp } from '../stores/app';

export type KeyboardLayout = 'ar' | 'ff';

let lastField: HTMLInputElement | HTMLTextAreaElement | null = null;

const isTextField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
  (el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type)) || el instanceof HTMLTextAreaElement;

/** Content language of a field (its own lang attribute; the page's lang is the UI language, not the field's). */
const fieldLang = (el: HTMLElement) => (el.getAttribute('lang') ?? '').split('-')[0];

// ───────────────────────── Arabic ─────────────────────────

const MARKS: [string, string][] = [
  ['َ', 'فتحة'], ['ً', 'تنوين فتح'], ['ُ', 'ضمة'], ['ٌ', 'تنوين ضم'],
  ['ِ', 'كسرة'], ['ٍ', 'تنوين كسر'], ['ْ', 'سكون'], ['ّ', 'شدة'], ['ٰ', 'ألف خنجرية'],
];
const HAMZA = ['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ', 'ٱ', 'ى', 'ة'];
const AR_PUNCT = ['،', '؛', '؟', '«', '»', 'ـ', '٪', '﴿', '﴾', '…'];
const DIGITS = ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'];
const AR_ROWS = [
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج', 'د'],
  ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
  ['ئ', 'ء', 'ؤ', 'ر', 'لا', 'ى', 'ة', 'و', 'ز', 'ظ', 'ذ'],
];

// ───────────────────────── Fulfulde ─────────────────────────

/** Letters of the alphabet in dictionary order; q v x z (loanwords only) are shown apart. */
const FF_ROWS = [
  ['a', 'b', 'ɓ', 'c', 'd', 'ɗ', 'e', 'f', 'g', 'h', 'i'],
  ['j', 'k', 'l', 'm', 'n', 'ɲ', 'ŋ', 'o', 'p', 'r', 's'],
  ['t', 'u', 'w', 'y', 'ƴ', 'ñ', 'ʼ'],
];
const FF_LOAN = ['q', 'v', 'x', 'z'];
const FF_SPECIAL = new Set(['ɓ', 'ɗ', 'ɲ', 'ŋ', 'ƴ', 'ñ', 'ʼ']);
const FF_PUNCT = [',', '.', ';', ':', '?', '!', '«', '»', '“', '”', '-', '’', '(', ')'];

function insert(text: string): void {
  const el = isTextField(document.activeElement) ? document.activeElement : lastField;
  if (!el || !el.isConnected) return;
  el.focus();
  // insertText goes through the browser's editing pipeline: React sees an input event and Ctrl+Z works.
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

const savedLayout = (): KeyboardLayout => (localStorage.getItem('ui.keyboardLayout') === 'ff' ? 'ff' : 'ar');

export function VirtualKeyboard() {
  const { t } = useTranslation();
  const toggle = useApp((s) => s.toggle);
  const [layout, setLayoutState] = useState<KeyboardLayout>(savedLayout);
  const [shift, setShift] = useState(false);
  const setLayout = (l: KeyboardLayout) => { setLayoutState(l); localStorage.setItem('ui.keyboardLayout', l); };

  useEffect(() => {
    const track = (e: FocusEvent) => {
      if (!isTextField(e.target)) return;
      lastField = e.target;
      // Follow the language of the field: Arabic keys for Arabic text, Fulfulde keys for Fulfulde.
      const lang = fieldLang(e.target);
      if (lang === 'ar' || lang === 'ff') setLayout(lang);
    };
    document.addEventListener('focusin', track);
    // Opened while a field already has the focus: follow that field too.
    const active = document.activeElement;
    if (isTextField(active)) {
      lastField = active;
      const lang = fieldLang(active);
      if (lang === 'ar' || lang === 'ff') setLayout(lang);
    }
    return () => document.removeEventListener('focusin', track);
  }, []);

  const key = (ch: string, label?: string, title?: string, cls = '') => (
    <button
      key={ch + (label ?? '')}
      type="button"
      className={`key ${cls}`}
      title={title}
      lang={layout}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the text field */}
      onClick={() => insert(ch)}
    >
      {label ?? ch}
    </button>
  );
  const ffKey = (ch: string, cls = '') => {
    const c = shift && ch !== 'ʼ' ? ch.toUpperCase() : ch;
    return key(c, undefined, undefined, `${cls} ${FF_SPECIAL.has(ch) ? 'special' : ''}`);
  };

  const switcher = (
    <div className="kb-switch" role="tablist">
      {(['ar', 'ff'] as const).map((l) => (
        <button key={l} type="button" role="tab" aria-selected={layout === l} className={layout === l ? 'on' : ''}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setLayout(l)}>
          {t(`keyboard.layouts.${l}`)}
        </button>
      ))}
    </div>
  );
  const head = (
    <div className="kb-head">
      <strong>{t('keyboard.title')}</strong>
      {switcher}
      <button type="button" className="icon-btn" title={t('keyboard.close')} onClick={() => toggle('showKeyboard')}>✕</button>
    </div>
  );

  if (layout === 'ff') {
    return (
      <div className="virtual-keyboard ff-keyboard" dir="ltr" role="group" aria-label={t('keyboard.layouts.ff')}>
        {head}
        <div className="kb-groups">
          <div className="kb-group"><span>{t('keyboard.punct')}</span>{FF_PUNCT.map((p) => key(p))}</div>
          <div className="kb-group"><span>{t('keyboard.loan')}</span>{FF_LOAN.map((l) => ffKey(l, 'loan'))}</div>
        </div>
        <div className="kb-letters">
          {FF_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => ffKey(l))}</div>)}
          <div className="kb-row">
            <button type="button" className={`key small shift ${shift ? 'on' : ''}`} aria-pressed={shift} title={t('keyboard.shift')}
              onMouseDown={(e) => e.preventDefault()} onClick={() => setShift(!shift)}>⇧ {t('keyboard.shift')}</button>
            {key(' ', '⎵', 'space', 'space')}
          </div>
        </div>
        <p className="kb-hint" dir="auto">
          {t('keyboard.ffTyping')}{' '}
          {FF_POSTFIX_HELP.map(([k, r]) => <span key={k} className="kb-combo"><kbd>{k}</kbd> → <b lang="ff">{r}</b></span>)}
        </p>
      </div>
    );
  }

  return (
    <div className="virtual-keyboard arabic-keyboard" dir="rtl" role="group" aria-label={t('keyboard.layouts.ar')}>
      {head}
      <div className="kb-groups">
        <div className="kb-group"><span>{t('keyboard.marks')}</span>{MARKS.map(([m, name]) => key(m, `◌${m}`, name, 'mark'))}</div>
        <div className="kb-group"><span>{t('keyboard.hamza')}</span>{HAMZA.map((h) => key(h))}</div>
        <div className="kb-group"><span>{t('keyboard.punct')}</span>{AR_PUNCT.map((p) => key(p))}{DIGITS.map((d) => key(d))}</div>
      </div>
      <div className="kb-letters">
        {AR_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => key(l))}</div>)}
        <div className="kb-row">{key(' ', '⎵', 'space', 'space')}{key('‌', 'ZWNJ', 'zero-width non-joiner', 'small')}</div>
      </div>
    </div>
  );
}

/**
 * Fulfulde letters from an ordinary keyboard: in a Fulfulde field (or any field
 * while the Fulfulde keyboard is open), «;» right after b d y n turns the letter
 * into ɓ ɗ ƴ ɲ, then ŋ, ñ… (see ffPostfix). Returns the uninstaller.
 */
export function installFulfuldeTyping(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== ';' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const el = e.target;
    if (!isTextField(el)) return;
    if (fieldLang(el) !== 'ff' && !document.querySelector('.ff-keyboard')) return;
    const pos = el.selectionStart ?? 0;
    if (pos === 0 || pos !== el.selectionEnd) return;
    // The character before the caret (one UTF-16 unit is enough: all letters involved are in the BMP).
    const next = ffPostfix(el.value.slice(pos - 1, pos));
    if (next === null) return;
    e.preventDefault();
    el.setSelectionRange(pos - 1, pos);
    if (!document.execCommand('insertText', false, next)) {
      el.setRangeText(next, pos - 1, pos, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}
